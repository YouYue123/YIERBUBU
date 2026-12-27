use std::{fs, io, path::PathBuf, sync::Mutex, time::Duration};

#[cfg(any(windows, target_os = "macos"))]
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tauri::{
    async_runtime::{self, JoinHandle},
    App, AppHandle, Emitter, LogicalSize, Manager, Monitor, PhysicalPosition, State, WebviewWindow,
    WebviewWindowBuilder,
};
#[cfg(any(windows, target_os = "macos"))]
use tauri::{
    menu::{CheckMenuItemBuilder, Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder},
    tray::TrayIcon,
};
use tauri_plugin_autostart::ManagerExt;

#[cfg(any(windows, target_os = "macos"))]
use crate::lan::{Action, Prank};
#[cfg(target_os = "macos")]
use crate::pet_input::macos::{self, InputStatus};

const SCALE_RANGE: std::ops::RangeInclusive<u16> = 25..=150;
const OPACITY_RANGE: std::ops::RangeInclusive<u16> = 10..=100;
#[cfg(target_os = "macos")]
const MACOS_SETTINGS_HEIGHT: f64 = 800.0;

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
pub enum Character {
    #[default]
    一二,
    布布,
}

/// 窗外城市场景。Auto 按定位（失败时前端按时区）选择；id 与前端 `SceneChoice` 一致。
#[derive(Clone, Copy, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SceneChoice {
    #[default]
    Auto,
    Shanghai,
    Beijing,
    HongKong,
    Xian,
    Nanjing,
    Changbaishan,
    Singapore,
    KualaLumpur,
    Phuket,
    Bali,
    Tokyo,
    Sydney,
    Paris,
    Geneva,
    Lucerne,
    Zermatt,
    SanFrancisco,
    Off,
}

impl SceneChoice {
    const ALL: [Self; 19] = [
        Self::Auto,
        Self::Shanghai,
        Self::Beijing,
        Self::HongKong,
        Self::Xian,
        Self::Nanjing,
        Self::Changbaishan,
        Self::Singapore,
        Self::KualaLumpur,
        Self::Phuket,
        Self::Bali,
        Self::Tokyo,
        Self::Sydney,
        Self::Paris,
        Self::Geneva,
        Self::Lucerne,
        Self::Zermatt,
        Self::SanFrancisco,
        Self::Off,
    ];

    /// 菜单项 id 后缀，与 serde 名称一致。
    fn id(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Shanghai => "shanghai",
            Self::Beijing => "beijing",
            Self::HongKong => "hongkong",
            Self::Xian => "xian",
            Self::Nanjing => "nanjing",
            Self::Changbaishan => "changbaishan",
            Self::Singapore => "singapore",
            Self::KualaLumpur => "kualalumpur",
            Self::Phuket => "phuket",
            Self::Bali => "bali",
            Self::Tokyo => "tokyo",
            Self::Sydney => "sydney",
            Self::Paris => "paris",
            Self::Geneva => "geneva",
            Self::Lucerne => "lucerne",
            Self::Zermatt => "zermatt",
            Self::SanFrancisco => "sanfrancisco",
            Self::Off => "off",
        }
    }

    #[cfg(any(windows, target_os = "macos"))]
    fn label(self) -> &'static str {
        match self {
            Self::Auto => "按所在城市",
            Self::Shanghai => "上海",
            Self::Beijing => "北京",
            Self::HongKong => "香港",
            Self::Xian => "西安",
            Self::Nanjing => "南京",
            Self::Changbaishan => "长白山",
            Self::Singapore => "新加坡",
            Self::KualaLumpur => "吉隆坡",
            Self::Phuket => "普吉岛",
            Self::Bali => "巴厘岛",
            Self::Tokyo => "东京",
            Self::Sydney => "悉尼",
            Self::Paris => "巴黎",
            Self::Geneva => "日内瓦",
            Self::Lucerne => "琉森",
            Self::Zermatt => "采尔马特",
            Self::SanFrancisco => "旧金山",
            Self::Off => "关闭",
        }
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct Preferences {
    character: Character,
    scale: u16,
    opacity: u16,
    always_on_top: bool,
    key_projection: bool,
    devices_face_pet: bool,
    scene: SceneChoice,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            character: Character::一二,
            scale: 100,
            opacity: 100,
            always_on_top: true,
            key_projection: false,
            devices_face_pet: false,
            scene: SceneChoice::Auto,
        }
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(tag = "kind", content = "value", rename_all = "camelCase")]
pub enum PreferenceChange {
    Character(Character),
    Scale(u16),
    Opacity(u16),
    AlwaysOnTop(bool),
    KeyProjection(bool),
    DevicesFacePet(bool),
    Scene(SceneChoice),
    Autostart(bool),
    #[cfg(target_os = "macos")]
    OverFullscreen(bool),
}

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
struct Position {
    x: i32,
    y: i32,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
struct SavedSettings {
    preferences: Preferences,
    position: Option<Position>,
    /// 上次定位换算出的城市场景（不保存坐标）；`location_known` 为假时前端按时区推测。
    detected_scene: Option<String>,
    location_known: bool,
    #[cfg(target_os = "macos")]
    macos_input_paused: bool,
    #[cfg(target_os = "macos")]
    macos_over_fullscreen: bool,
}

struct SettingsFile {
    path: PathBuf,
    saved: SavedSettings,
    pending_save: Option<JoinHandle<()>>,
}

impl SettingsFile {
    fn load(path: PathBuf) -> Self {
        let mut saved = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|error| {
                eprintln!("failed to read pet settings: {error}");
                SavedSettings::default()
            }),
            Err(error) => {
                if error.kind() != io::ErrorKind::NotFound {
                    eprintln!("failed to open pet settings: {error}");
                }
                SavedSettings::default()
            }
        };
        if !SCALE_RANGE.contains(&saved.preferences.scale) {
            saved.preferences.scale = 100;
        }
        if !OPACITY_RANGE.contains(&saved.preferences.opacity) {
            saved.preferences.opacity = 100;
        }
        Self {
            path,
            saved,
            pending_save: None,
        }
    }

    fn save(&self) -> io::Result<()> {
        if let Some(directory) = self.path.parent() {
            fs::create_dir_all(directory)?;
        }
        let temp = self
            .path
            .with_extension(format!("{}.tmp", std::process::id()));
        fs::write(&temp, serde_json::to_vec(&self.saved)?)?;
        fs::rename(&temp, &self.path)
    }
}

pub struct Desktop {
    file: Mutex<SettingsFile>,
    base_size: LogicalSize<f64>,
    settings_window: Mutex<()>,
    #[cfg(any(windows, target_os = "macos"))]
    visible: AtomicBool,
    #[cfg(any(windows, target_os = "macos"))]
    paused: AtomicBool,
    #[cfg(any(windows, target_os = "macos"))]
    click_through: AtomicBool,
    #[cfg(any(windows, target_os = "macos"))]
    settings_focused: AtomicBool,
}

impl Desktop {
    fn size(&self, scale: u16) -> LogicalSize<f64> {
        let factor = f64::from(scale) / 100.0;
        LogicalSize::new(
            self.base_size.width * factor,
            self.base_size.height * factor,
        )
    }

    /// 双人互动要告诉对方的：当班的是谁，桌宠是不是藏起来了。
    pub fn lan_presence(&self) -> (Character, bool) {
        let character = self.file.lock().unwrap().saved.preferences.character;
        #[cfg(any(windows, target_os = "macos"))]
        let hidden = !self.visible.load(Ordering::Relaxed);
        #[cfg(not(any(windows, target_os = "macos")))]
        let hidden = false;
        (character, hidden)
    }

    #[cfg(any(windows, target_os = "macos"))]
    pub fn input_enabled(&self) -> bool {
        self.visible.load(Ordering::Relaxed)
            && !self.paused.load(Ordering::Relaxed)
            && !self.settings_focused.load(Ordering::Relaxed)
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    fn input_enabled(&self) -> bool {
        true
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetSettings {
    preferences: Preferences,
    detected_scene: Option<String>,
    location_known: bool,
    input_enabled: bool,
    autostart: bool,
    #[cfg(windows)]
    game_mode: bool,
    #[cfg(target_os = "macos")]
    macos_input: InputStatus,
    #[cfg(target_os = "macos")]
    over_fullscreen: bool,
}

#[tauri::command]
pub fn get_pet_settings(app: AppHandle, desktop: State<'_, Desktop>) -> PetSettings {
    #[cfg(target_os = "macos")]
    let macos_input = {
        let paused = desktop.file.lock().unwrap().saved.macos_input_paused;
        macos::sync(&app, paused)
    };
    #[cfg(target_os = "macos")]
    let over_fullscreen = desktop.file.lock().unwrap().saved.macos_over_fullscreen;
    let (detected_scene, location_known) = {
        let file = desktop.file.lock().unwrap();
        (file.saved.detected_scene.clone(), file.saved.location_known)
    };
    PetSettings {
        preferences: desktop.file.lock().unwrap().saved.preferences,
        detected_scene,
        location_known,
        input_enabled: desktop.input_enabled(),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        #[cfg(windows)]
        game_mode: crate::game_mode::is_elevated(),
        #[cfg(target_os = "macos")]
        macos_input,
        #[cfg(target_os = "macos")]
        over_fullscreen,
    }
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn set_macos_input(
    window: WebviewWindow,
    desktop: State<'_, Desktop>,
    enabled: bool,
) -> Result<InputStatus, String> {
    if window.label() != "settings" {
        return Err("请从桌宠设置调整键鼠同步".into());
    }
    let app = window.app_handle();
    let paused = !enabled;
    {
        let mut file = desktop.file.lock().unwrap();
        let previous = file.saved.macos_input_paused;
        if previous != paused {
            file.saved.macos_input_paused = paused;
            if let Err(error) = file.save() {
                file.saved.macos_input_paused = previous;
                return Err(error.to_string());
            }
            if let Some(task) = file.pending_save.take() {
                task.abort();
            }
        }
    }
    if enabled {
        macos::request_permission();
    }
    Ok(macos::sync(app, paused))
}

#[tauri::command]
pub fn set_pet_preference(
    app: AppHandle,
    desktop: State<'_, Desktop>,
    change: PreferenceChange,
) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("找不到桌宠窗口")?;
    match change {
        PreferenceChange::Scale(scale) => {
            if !SCALE_RANGE.contains(&scale) {
                return Err("不支持这个尺寸".into());
            }
            if scale == desktop.file.lock().unwrap().saved.preferences.scale {
                return Ok(());
            }
            resize_window(&window, desktop.size(scale)).map_err(|error| error.to_string())?;
        }
        PreferenceChange::AlwaysOnTop(value) => {
            window
                .set_always_on_top(value)
                .map_err(|error| error.to_string())?;
        }
        PreferenceChange::Autostart(enabled) => {
            let manager = app.autolaunch();
            let result = if enabled {
                manager.enable()
            } else {
                manager.disable()
            };
            return result.map_err(|error| error.to_string());
        }
        #[cfg(target_os = "macos")]
        PreferenceChange::OverFullscreen(enabled) => {
            set_over_fullscreen(&app, enabled).map_err(|error| error.to_string())?;
            if let Some(settings) = app.get_webview_window("settings") {
                let _ = settings.set_focus();
            }
        }
        _ => {}
    }
    let mut file = desktop.file.lock().unwrap();
    match change {
        PreferenceChange::Character(value) => file.saved.preferences.character = value,
        PreferenceChange::Scale(value) => file.saved.preferences.scale = value,
        PreferenceChange::Opacity(value) => {
            if !OPACITY_RANGE.contains(&value) {
                return Err("透明度需在 10% 到 100% 之间".into());
            }
            if file.saved.preferences.opacity == value {
                return Ok(());
            }
            file.saved.preferences.opacity = value;
        }
        PreferenceChange::AlwaysOnTop(value) => file.saved.preferences.always_on_top = value,
        PreferenceChange::KeyProjection(value) => file.saved.preferences.key_projection = value,
        PreferenceChange::DevicesFacePet(value) => file.saved.preferences.devices_face_pet = value,
        PreferenceChange::Scene(value) => file.saved.preferences.scene = value,
        PreferenceChange::Autostart(_) => unreachable!(),
        #[cfg(target_os = "macos")]
        PreferenceChange::OverFullscreen(value) => file.saved.macos_over_fullscreen = value,
    }
    let preferences = file.saved.preferences;
    let saved = if matches!(change, PreferenceChange::Scale(_) | PreferenceChange::Opacity(_)) {
        schedule_settings_save(&app, &mut file);
        Ok(())
    } else {
        if let Some(task) = file.pending_save.take() {
            task.abort();
        }
        file.save()
    };
    drop(file);
    // Character-only idle actions (makeup, nose-pick) appear in the tray menu per character.
    #[cfg(any(windows, target_os = "macos"))]
    if matches!(change, PreferenceChange::Character(_)) {
        if let Err(error) = refresh_tray_menu(&app) {
            eprintln!("failed to refresh tray menu: {error}");
        }
    }
    if matches!(
        change,
        PreferenceChange::Character(_)
            | PreferenceChange::Opacity(_)
            | PreferenceChange::KeyProjection(_)
            | PreferenceChange::DevicesFacePet(_)
            | PreferenceChange::Scene(_)
    ) {
        window
            .emit("pet-preferences", preferences)
            .map_err(|error| error.to_string())?;
    }
    if matches!(change, PreferenceChange::Scene(SceneChoice::Auto)) {
        crate::location::request(&app);
    }
    saved.map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn open_pet_settings(app: AppHandle) -> Result<(), String> {
    open_panel(app, "settings").await
}

async fn open_panel(app: AppHandle, label: &'static str) -> Result<(), String> {
    async_runtime::spawn_blocking(move || show_panel(&app, label))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

/// 打开设置或写便利贴的窗口；已经开着就带到最前面。
fn show_panel(app: &AppHandle, label: &str) -> tauri::Result<()> {
    let desktop = app.state::<Desktop>();
    let _opening = desktop.settings_window.lock().unwrap();
    if let Some(window) = app.get_webview_window(label) {
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }

    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == label)
        .expect("desktop panel window is configured");
    let builder = WebviewWindowBuilder::from_config(app, config)?;
    #[cfg(target_os = "macos")]
    let builder = if label == "settings" {
        builder.inner_size(config.width, MACOS_SETTINGS_HEIGHT)
    } else {
        builder
    };
    #[cfg(windows)]
    let builder = {
        let tray = app
            .tray_by_id("pet-tray")
            .expect("Windows tray is configured");
        // Set the owner at creation so the shell never sees an independent taskbar window.
        builder.owner_raw(tray_owner(&tray)?)
    };
    let window = builder.build()?;
    window.show()?;
    window.set_focus()
}

#[cfg(windows)]
fn tray_owner(tray: &TrayIcon) -> tauri::Result<windows::Win32::Foundation::HWND> {
    let owner = tray.with_inner_tray_icon(|icon| icon.window_handle() as usize)?;
    Ok(windows::Win32::Foundation::HWND(owner as *mut _))
}

#[cfg(target_os = "macos")]
fn set_over_fullscreen(app: &AppHandle, enabled: bool) -> tauri::Result<()> {
    app.set_activation_policy(if enabled {
        tauri::ActivationPolicy::Accessory
    } else {
        tauri::ActivationPolicy::Regular
    })?;
    if let Some(window) = app.get_webview_window("main") {
        crate::dock_menu::set_overlay(&window, enabled)?;
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub fn with_launch_policy(mut app: App) -> App {
    let over_fullscreen = app.path().app_config_dir().is_ok_and(|directory| {
        SettingsFile::load(directory.join("desktop.json"))
            .saved
            .macos_over_fullscreen
    });
    if over_fullscreen {
        app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    }
    app
}

#[cfg(any(windows, target_os = "macos"))]
pub fn set_settings_focus(app: &AppHandle, focused: bool) {
    let desktop = app.state::<Desktop>();
    if desktop.settings_focused.swap(focused, Ordering::Relaxed) != focused {
        let _ = app.emit_to("main", "pet-input-enabled", desktop.input_enabled());
    }
}

pub fn setup(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .expect("desktop pet window is configured")
        .clone();
    let file = SettingsFile::load(app.path().app_config_dir()?.join("desktop.json"));
    let initial = file.saved.preferences;
    let position = file.saved.position;
    #[cfg(target_os = "macos")]
    let macos_input_paused = file.saved.macos_input_paused;
    #[cfg(target_os = "macos")]
    let macos_over_fullscreen = file.saved.macos_over_fullscreen;
    app.manage(Desktop {
        file: Mutex::new(file),
        base_size: LogicalSize::new(config.width, config.height),
        settings_window: Mutex::new(()),
        #[cfg(any(windows, target_os = "macos"))]
        visible: AtomicBool::new(true),
        #[cfg(any(windows, target_os = "macos"))]
        paused: AtomicBool::new(false),
        #[cfg(any(windows, target_os = "macos"))]
        click_through: AtomicBool::new(false),
        #[cfg(any(windows, target_os = "macos"))]
        settings_focused: AtomicBool::new(false),
    });

    let size = app.state::<Desktop>().size(initial.scale);
    config.width = size.width;
    config.height = size.height;
    config.always_on_top = initial.always_on_top;
    config.visible = false;
    let builder = WebviewWindowBuilder::from_config(app, &config)?;
    #[cfg(target_os = "macos")]
    let builder = builder.visible_on_all_workspaces(true);
    #[cfg(windows)]
    let (builder, tray) = {
        let tray = app
            .tray_by_id("pet-tray")
            .expect("Windows tray is configured");
        // The tray owns the pet window, including while it has keyboard focus.
        (builder.owner_raw(tray_owner(&tray)?), tray)
    };
    let window = builder.build()?;
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        use windows::Win32::Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE,
        };
        let color = DWMWA_COLOR_NONE;
        // Windows 11 can draw a DWM border even on an undecorated pet window.
        // Older versions ignore this attribute.
        let _ = unsafe {
            DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                std::ptr::from_ref(&color).cast(),
                std::mem::size_of_val(&color) as u32,
            )
        };
    }
    let result = match position {
        Some(position) if position_is_reachable(&window, position, size) => {
            window.set_position(PhysicalPosition::new(position.x, position.y))
        }
        _ => reset_position(&window, size),
    };
    if let Err(error) = result {
        eprintln!("failed to restore pet position: {error}");
    }
    if let Err(error) = crate::claude_bridge::start(app.handle()) {
        eprintln!("failed to start Claude bridge: {error}");
    }
    if let Err(error) = crate::lan::start(app.handle()) {
        eprintln!("failed to start LAN play: {error}");
    }
    #[cfg(windows)]
    setup_tray(app, &tray)?;
    #[cfg(target_os = "macos")]
    if let Some(tray) = app.tray_by_id("pet-tray") {
        setup_tray(app, &tray)?;
    }
    // The tray menu and the right-click popup share item ids, so one handler serves both.
    #[cfg(any(windows, target_os = "macos"))]
    app.on_menu_event(|app, event| {
        let Some(action) = menu_action(app, event.id().as_ref()) else {
            return;
        };
        if let Err(error) = run_menu_action(app, action) {
            eprintln!("failed to apply menu action: {error}");
        }
    });
    #[cfg(target_os = "macos")]
    if macos_over_fullscreen {
        set_over_fullscreen(app.handle(), true)?;
    }
    #[cfg(target_os = "macos")]
    crate::dock_menu::install(app.handle());
    window.show()?;
    #[cfg(windows)]
    match crate::pet_input::PetInput::start(app.handle().clone()) {
        Ok(input) => {
            app.manage(input);
        }
        Err(error) => eprintln!("failed to start Windows background input: {error}"),
    }
    #[cfg(target_os = "macos")]
    macos::sync(app.handle(), macos_input_paused);
    if initial.scene == SceneChoice::Auto {
        crate::location::request(app.handle());
    }
    if let Ok(position) = window.outer_position() {
        remember_position(app.handle(), position);
    }
    Ok(())
}

fn position_is_reachable(
    window: &WebviewWindow,
    position: Position,
    size: LogicalSize<f64>,
) -> bool {
    window.available_monitors().is_ok_and(|monitors| {
        monitors.iter().any(|monitor| {
            let area = monitor.work_area();
            let size = size.to_physical::<i32>(monitor.scale_factor());
            let margin = (50.0 * monitor.scale_factor()).round() as i32;
            let visible_width = position
                .x
                .saturating_add(size.width)
                .min(area.position.x + area.size.width as i32)
                .saturating_sub(position.x.max(area.position.x));
            let visible_height = position
                .y
                .saturating_add(size.height)
                .min(area.position.y + area.size.height as i32)
                .saturating_sub(position.y.max(area.position.y));
            visible_width >= margin && visible_height >= margin
        })
    })
}

fn reset_position(window: &WebviewWindow, size: LogicalSize<f64>) -> tauri::Result<()> {
    let monitor = window
        .primary_monitor()?
        .or_else(|| window.current_monitor().ok().flatten());
    if let Some(monitor) = monitor {
        window.set_position(bottom_right(&monitor, size))?;
    }
    Ok(())
}

fn resize_window(window: &WebviewWindow, size: LogicalSize<f64>) -> tauri::Result<()> {
    window.set_size(size)?;
    if let (Ok(Some(monitor)), Ok(position)) = (window.current_monitor(), window.outer_position()) {
        let area = monitor.work_area();
        let size = size.to_physical::<i32>(monitor.scale_factor());
        let target = PhysicalPosition::new(
            position.x.clamp(
                area.position.x,
                area.position.x + (area.size.width as i32 - size.width).max(0),
            ),
            position.y.clamp(
                area.position.y,
                area.position.y + (area.size.height as i32 - size.height).max(0),
            ),
        );
        if target != position {
            if let Err(error) = window.set_position(target) {
                eprintln!("failed to keep resized pet on screen: {error}");
            }
        }
    }
    Ok(())
}

fn bottom_right(monitor: &Monitor, size: LogicalSize<f64>) -> PhysicalPosition<i32> {
    let area = monitor.work_area();
    let size = size.to_physical::<i32>(monitor.scale_factor());
    let margin = (16.0 * monitor.scale_factor()).round() as i32;
    PhysicalPosition::new(
        area.position.x + (area.size.width as i32 - size.width - margin).max(0),
        area.position.y + (area.size.height as i32 - size.height - margin).max(0),
    )
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DetectedScene {
    scene: Option<String>,
    known: bool,
}

/// 定位结果回来后记住城市场景并通知桌宠。坐标在 `location` 模块里就已丢弃。
pub fn set_detected_scene(app: &AppHandle, result: crate::location::LocationResult) {
    let Some(desktop) = app.try_state::<Desktop>() else {
        return;
    };
    let (scene, known) = match result {
        crate::location::LocationResult::Found(scene) => (scene.map(str::to_owned), true),
        // 拒绝或失败时不覆盖上次成功的结果。
        crate::location::LocationResult::Unavailable => {
            let file = desktop.file.lock().unwrap();
            (file.saved.detected_scene.clone(), file.saved.location_known)
        }
    };
    {
        let mut file = desktop.file.lock().unwrap();
        if file.saved.detected_scene != scene || file.saved.location_known != known {
            file.saved.detected_scene = scene.clone();
            file.saved.location_known = known;
            schedule_settings_save(app, &mut file);
        }
    }
    let _ = app.emit_to("main", "pet-scene-detected", DetectedScene { scene, known });
}

pub fn remember_position(app: &AppHandle, at: PhysicalPosition<i32>) {
    let Some(desktop) = app.try_state::<Desktop>() else {
        return;
    };
    let mut file = desktop.file.lock().unwrap();
    let position = Position { x: at.x, y: at.y };
    if file.saved.position == Some(position) {
        return;
    }
    file.saved.position = Some(position);
    schedule_settings_save(app, &mut file);
}

fn schedule_settings_save(app: &AppHandle, file: &mut SettingsFile) {
    if let Some(task) = file.pending_save.take() {
        task.abort();
    }
    let app = app.clone();
    file.pending_save = Some(async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(250)).await;
        flush_settings(&app);
    }));
}

#[cfg(target_os = "macos")]
pub fn pet_needs_recovery(app: &AppHandle) -> bool {
    app.try_state::<Desktop>().is_some_and(|desktop| {
        !desktop.visible.load(Ordering::Relaxed) || desktop.click_through.load(Ordering::Relaxed)
    })
}

pub fn focus_existing(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    #[cfg(any(windows, target_os = "macos"))]
    if let Some(desktop) = app.try_state::<Desktop>() {
        #[cfg(target_os = "macos")]
        if desktop.click_through.load(Ordering::Relaxed) {
            if let Err(error) = run_menu_action(app, MenuAction::DisablePassThrough) {
                eprintln!("恢复桌宠点击失败: {error}");
            }
        }
        let _ = set_visible(&window, &desktop, true);
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

pub fn flush_settings(app: &AppHandle) {
    if let Some(desktop) = app.try_state::<Desktop>() {
        let mut file = desktop.file.lock().unwrap();
        if file.pending_save.take().is_some() {
            if let Err(error) = file.save() {
                eprintln!("failed to save pet settings: {error}");
            }
        }
    }
}
/// Idle animations the user can start from a menu. `name()` must match the frontend's `IdleKind`.
#[cfg(any(windows, target_os = "macos"))]
#[derive(Clone, Copy)]
pub enum IdleKind {
    Tea,
    Boba,
    Cola,
    Noodle,
    Drumstick,
    Cookie,
    Stretch,
    Whistle,
    Makeup,
    NosePick,
    Fishing,
    Phone,
    Sleep,
}

#[cfg(any(windows, target_os = "macos"))]
impl IdleKind {
    const SNACKS: [Self; 6] = [
        Self::Tea,
        Self::Boba,
        Self::Cola,
        Self::Noodle,
        Self::Drumstick,
        Self::Cookie,
    ];
    const SHORT: [Self; 4] = [
        Self::Stretch,
        Self::Whistle,
        Self::Makeup,
        Self::NosePick,
    ];
    const LONG: [Self; 3] = [Self::Fishing, Self::Phone, Self::Sleep];

    fn name(self) -> &'static str {
        match self {
            Self::Tea => "tea",
            Self::Boba => "boba",
            Self::Cola => "cola",
            Self::Noodle => "noodle",
            Self::Drumstick => "drumstick",
            Self::Cookie => "cookie",
            Self::Stretch => "stretch",
            Self::Whistle => "whistle",
            Self::Makeup => "makeup",
            Self::NosePick => "nosePick",
            Self::Fishing => "fishing",
            Self::Phone => "phone",
            Self::Sleep => "sleep",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Tea => "喝热茶",
            Self::Boba => "喝珍珠奶茶",
            Self::Cola => "喝可乐",
            Self::Noodle => "吃泡面",
            Self::Drumstick => "啃鸡腿",
            Self::Cookie => "吃饼干",
            Self::Stretch => "伸懒腰",
            Self::Whistle => "吹口哨",
            Self::Makeup => "补妆",
            Self::NosePick => "抠鼻屎",
            Self::Fishing => "转椅摸鱼",
            Self::Phone => "偷偷玩手机",
            Self::Sleep => "趴桌打瞌睡",
        }
    }

    fn available_for(self, character: Character) -> bool {
        match self {
            Self::Makeup => matches!(character, Character::一二),
            Self::NosePick => matches!(character, Character::布布),
            _ => true,
        }
    }

    fn from_name(name: &str) -> Option<Self> {
        Self::SNACKS
            .into_iter()
            .chain(Self::SHORT)
            .chain(Self::LONG)
            .find(|kind| kind.name() == name)
    }
}

#[cfg(any(windows, target_os = "macos"))]
const IDLE_ITEM_PREFIX: &str = "idle:";
#[cfg(any(windows, target_os = "macos"))]
const SCENE_ITEM_PREFIX: &str = "scene:";
/// 「窗外风景」菜单按国家分组，顺序与设置页的下拉列表一致。
#[cfg(any(windows, target_os = "macos"))]
const SCENE_COUNTRIES: [(&str, &[SceneChoice]); 10] = [
    (
        "中国",
        &[
            SceneChoice::Shanghai,
            SceneChoice::Beijing,
            SceneChoice::HongKong,
            SceneChoice::Xian,
            SceneChoice::Nanjing,
            SceneChoice::Changbaishan,
        ],
    ),
    (
        "瑞士",
        &[
            SceneChoice::Geneva,
            SceneChoice::Lucerne,
            SceneChoice::Zermatt,
        ],
    ),
    ("法国", &[SceneChoice::Paris]),
    ("日本", &[SceneChoice::Tokyo]),
    ("新加坡", &[SceneChoice::Singapore]),
    ("马来西亚", &[SceneChoice::KualaLumpur]),
    ("泰国", &[SceneChoice::Phuket]),
    ("印度尼西亚", &[SceneChoice::Bali]),
    ("澳大利亚", &[SceneChoice::Sydney]),
    ("美国", &[SceneChoice::SanFrancisco]),
];
/// 串门子菜单：id 后缀与前端 `Prank` 一致，"random" 表示随便挑一个。
const VISIT_ITEM_PREFIX: &str = "visit:";
const VISIT_PRANKS: [(&str, &str); 4] = [
    ("random", "随便捣乱"),
    ("bonk", "扔纸团"),
    ("note", "贴便利贴"),
    ("lights", "关灯"),
];

/// 双人互动子菜单。配对后才有；id 后缀对应要发给对方的捣乱。
#[cfg(any(windows, target_os = "macos"))]
const LAN_ITEM_PREFIX: &str = "lan:";
#[cfg(any(windows, target_os = "macos"))]
const LAN_PRANKS: [(&str, &str, Prank); 3] = [
    ("bonk", "扔纸团", Prank::Bonk),
    ("note", "贴鬼脸便利贴", Prank::Note),
    ("lights", "关 TA 的灯", Prank::Lights),
];

/// Builds the pet menu from the current state. The tray and the right-click popup both use it.
#[cfg(any(windows, target_os = "macos"))]
fn build_pet_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let desktop = app.state::<Desktop>();
    let character = desktop.file.lock().unwrap().saved.preferences.character;
    let visit_label = match character {
        Character::一二 => "叫布布来串门",
        Character::布布 => "叫一二来串门",
    };
    let mut visit_menu = SubmenuBuilder::new(app, visit_label);
    for (index, (id, label)) in VISIT_PRANKS.into_iter().enumerate() {
        visit_menu = visit_menu.text(format!("{VISIT_ITEM_PREFIX}{id}"), label);
        if index == 0 {
            visit_menu = visit_menu.separator();
        }
    }
    let visit_menu = visit_menu.build()?;
    let (lan_paired, lan_online, lan_quiet) = crate::lan::menu(app);
    let mut lan_menu = SubmenuBuilder::new(app, if lan_online { "去找 TA" } else { "去找 TA（不在线）" })
        .item(&MenuItemBuilder::with_id("lan-write", "写便利贴…").enabled(lan_online).build(app)?)
        .separator();
    for (id, label, _) in LAN_PRANKS {
        let item = MenuItemBuilder::with_id(format!("{LAN_ITEM_PREFIX}{id}"), label);
        lan_menu = lan_menu.item(&item.enabled(lan_online).build(app)?);
    }
    let lan_menu = lan_menu
        .separator()
        .item(&CheckMenuItemBuilder::with_id("lan-quiet", "勿扰").checked(lan_quiet).build(app)?)
        .build()?;
    let item_id = |kind: IdleKind| format!("{IDLE_ITEM_PREFIX}{}", kind.name());
    let mut idle_menu = SubmenuBuilder::new(app, "待机动作");
    for kind in IdleKind::SNACKS {
        idle_menu = idle_menu.text(item_id(kind), kind.label());
    }
    idle_menu = idle_menu.separator();
    for kind in IdleKind::SHORT.into_iter().filter(|kind| kind.available_for(character)) {
        idle_menu = idle_menu.text(item_id(kind), kind.label());
    }
    idle_menu = idle_menu.separator();
    for kind in IdleKind::LONG {
        idle_menu = idle_menu.text(item_id(kind), kind.label());
    }
    let idle_menu = idle_menu.build()?;

    let visible = desktop.visible.load(Ordering::Relaxed);
    let paused = desktop.paused.load(Ordering::Relaxed);
    let click_through = desktop.click_through.load(Ordering::Relaxed);
    let current_scene = desktop.file.lock().unwrap().saved.preferences.scene;
    let scene_item = |choice: SceneChoice, label: &str| {
        CheckMenuItemBuilder::with_id(format!("{SCENE_ITEM_PREFIX}{}", choice.id()), label)
            .checked(choice == current_scene)
            .build(app)
    };
    let mut scene_menu = SubmenuBuilder::new(app, "窗外风景")
        .item(&scene_item(SceneChoice::Auto, SceneChoice::Auto.label())?)
        .separator();
    for (country, places) in SCENE_COUNTRIES {
        // 只有一个地点的国家直接列出来，不用多点一层。
        if let [place] = *places {
            let label = if country == place.label() {
                country.to_string()
            } else {
                format!("{country} · {}", place.label())
            };
            scene_menu = scene_menu.item(&scene_item(place, &label)?);
            continue;
        }
        let mut country_menu = SubmenuBuilder::new(app, country);
        for &place in places {
            country_menu = country_menu.item(&scene_item(place, place.label())?);
        }
        scene_menu = scene_menu.item(&country_menu.build()?);
    }
    scene_menu = scene_menu
        .separator()
        .item(&scene_item(SceneChoice::Off, SceneChoice::Off.label())?);
    let scene_menu = scene_menu.build()?;
    let (claude_enabled, claude_label) = crate::claude_bridge::menu_state(app);
    let claude_toggle = CheckMenuItemBuilder::with_id("claude-enabled", "连接 Claude")
        .checked(claude_enabled)
        .build(app)?;
    let claude_status = MenuItemBuilder::with_id("claude-status", claude_label)
        .enabled(false)
        .build(app)?;
    let menu = MenuBuilder::new(app)
        .text("settings", "设置…")
        .separator()
        .item(&idle_menu)
        .text("stats", "今日统计牌")
        .item(&visit_menu);
    let menu = if lan_paired {
        menu.item(&lan_menu)
    } else {
        menu.text("lan-pair", "和 TA 配对…")
    };
    menu
        .separator()
        .item(&scene_menu)
        .separator()
        .item(&claude_toggle)
        .item(&claude_status)
        .separator()
        .text("visibility", if visible { "隐藏桌宠" } else { "显示桌宠" })
        .text("pause-input", if paused { "恢复键鼠响应" } else { "暂停键鼠响应" })
        .text(
            "click-through",
            if click_through { "关闭鼠标穿透" } else { "开启鼠标穿透" },
        )
        .text("reset-position", "重置位置")
        .separator()
        .text("quit", "退出")
        .build()
}

#[cfg(any(windows, target_os = "macos"))]
fn menu_action(app: &AppHandle, id: &str) -> Option<MenuAction> {
    let desktop = app.state::<Desktop>();
    Some(match id {
        // 配对在设置页里做。
        "settings" | "lan-pair" => MenuAction::Settings,
        "lan-write" => MenuAction::WriteNote,
        "lan-quiet" => MenuAction::ToggleQuiet,
        "visibility" if desktop.visible.load(Ordering::Relaxed) => MenuAction::Hide,
        "visibility" => MenuAction::Show,
        "pause-input" if desktop.paused.load(Ordering::Relaxed) => MenuAction::Resume,
        "pause-input" => MenuAction::Pause,
        "click-through" if desktop.click_through.load(Ordering::Relaxed) => {
            MenuAction::DisablePassThrough
        }
        "click-through" => MenuAction::EnablePassThrough,
        "reset-position" => MenuAction::Reset,
        "stats" => MenuAction::Stats,
        "claude-enabled" => MenuAction::ToggleClaude,
        "quit" => MenuAction::Quit,
        _ if id.starts_with(VISIT_ITEM_PREFIX) => {
            let name = &id[VISIT_ITEM_PREFIX.len()..];
            MenuAction::Visit(VISIT_PRANKS.into_iter().find(|(prank, _)| *prank == name)?.0)
        }
        _ if id.starts_with(LAN_ITEM_PREFIX) => {
            let name = &id[LAN_ITEM_PREFIX.len()..];
            MenuAction::LanPrank(LAN_PRANKS.into_iter().find(|(prank, ..)| *prank == name)?.2)
        }
        _ if id.starts_with(SCENE_ITEM_PREFIX) => {
            let name = &id[SCENE_ITEM_PREFIX.len()..];
            MenuAction::Scene(SceneChoice::ALL.into_iter().find(|choice| choice.id() == name)?)
        }
        _ => MenuAction::PlayIdle(IdleKind::from_name(id.strip_prefix(IDLE_ITEM_PREFIX)?)?),
    })
}

#[cfg(any(windows, target_os = "macos"))]
fn setup_tray(app: &App, tray: &TrayIcon) -> tauri::Result<()> {
    tray.set_menu(Some(build_pet_menu(app.handle())?))
}

/// The tray menu is rebuilt rather than patched so its labels and idle list never drift from state.
#[cfg(any(windows, target_os = "macos"))]
pub fn refresh_tray_menu(app: &AppHandle) -> tauri::Result<()> {
    match app.tray_by_id("pet-tray") {
        Some(tray) => tray.set_menu(Some(build_pet_menu(app)?)),
        None => Ok(()),
    }
}

#[cfg(any(windows, target_os = "macos"))]
fn set_visible(window: &WebviewWindow, desktop: &Desktop, visible: bool) -> tauri::Result<()> {
    if visible {
        window.show()?;
    } else {
        window.hide()?;
    }
    desktop.visible.store(visible, Ordering::Relaxed);
    let _ = window.emit("pet-input-enabled", desktop.input_enabled());
    refresh_tray_menu(window.app_handle())
}

#[cfg(any(windows, target_os = "macos"))]
#[derive(Clone, Copy)]
pub enum MenuAction {
    Settings,
    Hide,
    Show,
    Pause,
    Resume,
    EnablePassThrough,
    DisablePassThrough,
    Reset,
    Scene(SceneChoice),
    /// 显示或收起桌宠右上方的今日统计挂牌。
    Stats,
    /// 另一位角色来捣乱；参数是捣乱方式（或 "random"）。
    Visit(&'static str),
    ToggleClaude,
    /// 打开写便利贴的小窗口。
    WriteNote,
    /// 去配对的那台电脑上捣乱。
    LanPrank(Prank),
    ToggleQuiet,
    Quit,
    PlayIdle(IdleKind),
}

#[cfg(any(windows, target_os = "macos"))]
pub fn run_menu_action(app: &AppHandle, action: MenuAction) -> Result<(), String> {
    if matches!(action, MenuAction::Quit) {
        static EXITING: AtomicBool = AtomicBool::new(false);
        if !EXITING.swap(true, Ordering::Relaxed) {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.emit("pet-exit", ());
            }
            let handle = app.clone();
            async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(2850)).await;
                handle.exit(0);
            });
        }
        return Ok(());
    }
    let window = app.get_webview_window("main").ok_or("找不到桌宠窗口")?;
    let desktop = app.state::<Desktop>();
    let apply = || -> tauri::Result<()> {
        match action {
            MenuAction::Settings => {
                let app = app.clone();
                async_runtime::spawn(async move {
                    if let Err(error) = open_pet_settings(app).await {
                        eprintln!("打开设置失败: {error}");
                    }
                });
            }
            MenuAction::Hide | MenuAction::Show => {
                set_visible(&window, &desktop, matches!(action, MenuAction::Show))?;
            }
            MenuAction::Pause | MenuAction::Resume => {
                let paused = matches!(action, MenuAction::Pause);
                desktop.paused.store(paused, Ordering::Relaxed);
                let _ = window.emit("pet-input-enabled", desktop.input_enabled());
                refresh_tray_menu(app)?;
            }
            MenuAction::EnablePassThrough | MenuAction::DisablePassThrough => {
                let enabled = matches!(action, MenuAction::EnablePassThrough);
                window.set_ignore_cursor_events(enabled)?;
                desktop.click_through.store(enabled, Ordering::Relaxed);
                refresh_tray_menu(app)?;
            }
            MenuAction::Reset => {
                let scale = desktop.file.lock().unwrap().saved.preferences.scale;
                reset_position(&window, desktop.size(scale))?;
                set_visible(&window, &desktop, true)?;
            }
            MenuAction::Scene(choice) => {
                if let Err(error) =
                    set_pet_preference(app.clone(), app.state(), PreferenceChange::Scene(choice))
                {
                    eprintln!("切换窗外风景失败: {error}");
                }
                // 无论成功与否都重建菜单，让勾选回到实际的选择。
                refresh_tray_menu(app)?;
            }
            MenuAction::Stats => {
                if !desktop.visible.load(Ordering::Relaxed) {
                    set_visible(&window, &desktop, true)?;
                }
                window.emit("pet-stats", ())?;
            }
            MenuAction::Visit(prank) => {
                if !desktop.visible.load(Ordering::Relaxed) {
                    set_visible(&window, &desktop, true)?;
                }
                window.emit("pet-visit", prank)?;
            }
            MenuAction::ToggleClaude => {
                let (enabled, _) = crate::claude_bridge::menu_state(app);
                if let Err(error) = crate::claude_bridge::set_enabled(app, !enabled) {
                    eprintln!("切换 Claude 联动失败: {error}");
                    // 失败时重建菜单，让勾选状态回到实际值。
                    refresh_tray_menu(app)?;
                }
            }
            MenuAction::WriteNote => {
                let app = app.clone();
                async_runtime::spawn(async move {
                    if let Err(error) = open_panel(app, "note").await {
                        eprintln!("打开便利贴失败: {error}");
                    }
                });
            }
            MenuAction::LanPrank(prank) => crate::lan::send(app, Action::Prank { prank }),
            MenuAction::ToggleQuiet => {
                crate::lan::toggle_quiet(app);
                // 状态没变时也重建一次，让勾选跟实际一致。
                refresh_tray_menu(app)?;
            }
            MenuAction::PlayIdle(kind) => {
                // Only show a hidden pet: showing a visible one would steal focus on macOS.
                if !desktop.visible.load(Ordering::Relaxed) {
                    set_visible(&window, &desktop, true)?;
                }
                window.emit("pet-play-idle", kind.name())?;
            }
            MenuAction::Quit => unreachable!(),
        }
        Ok(())
    };
    apply().map_err(|e| e.to_string())
}

/// Shows the native pet menu at the cursor. Its clicks arrive through the global menu handler.
#[cfg(any(windows, target_os = "macos"))]
#[tauri::command]
pub fn open_pet_menu(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从桌宠打开菜单".into());
    }
    let menu = build_pet_menu(window.app_handle()).map_err(|e| e.to_string())?;
    window.popup_menu(&menu).map_err(|e| e.to_string())
}

#[cfg(not(any(windows, target_os = "macos")))]
#[tauri::command]
pub async fn open_pet_menu(app: AppHandle) -> Result<(), String> {
    open_pet_settings(app).await
}

#[cfg(all(test, any(windows, target_os = "macos")))]
mod tests {
    use super::*;

    #[test]
    fn every_scene_is_listed_under_one_country() {
        for choice in SceneChoice::ALL {
            let listed = SCENE_COUNTRIES
                .iter()
                .flat_map(|(_, places)| places.iter())
                .filter(|&&place| place == choice)
                .count();
            let expected = usize::from(!matches!(choice, SceneChoice::Auto | SceneChoice::Off));
            assert_eq!(listed, expected, "{}", choice.id());
        }
    }
}
