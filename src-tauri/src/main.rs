#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::Manager;

mod claude_bridge;
mod countdown;
mod desktop;
mod lan;
mod location;
mod store;
#[cfg(target_os = "macos")]
mod dock_menu;
#[cfg(windows)]
mod game_mode;
#[cfg(any(windows, target_os = "macos"))]
mod pet_input;

fn main() {
    #[cfg(windows)]
    if let Err(error) = game_mode::prepare_startup() {
        eprintln!("failed to start Windows game mode: {error}");
        std::process::exit(1);
    }

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            desktop::focus_existing(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ));
    #[cfg(windows)]
    let builder = builder.device_event_filter(tauri::DeviceEventFilter::Always);

    let app = builder
        .setup(desktop::setup)
        .invoke_handler(tauri::generate_handler![
            desktop::get_pet_settings,
            desktop::set_pet_preference,
            desktop::open_pet_settings,
            desktop::open_pet_menu,
            claude_bridge::get_claude_status,
            claude_bridge::get_claude_bridge,
            claude_bridge::set_claude_enabled,
            claude_bridge::set_claude_hooks,
            lan::get_lan_status,
            lan::host_lan_pairing,
            lan::join_lan_pairing,
            lan::cancel_lan_pairing,
            lan::unpair_lan,
            lan::set_lan_quiet,
            lan::send_lan_rub,
            lan::get_memo_book,
            lan::write_memo,
            lan::delete_memo,
            lan::undo_delete_memo,
            lan::read_memos,
            lan::close_memo_book,
            countdown::get_countdowns,
            countdown::add_countdown,
            countdown::remove_countdown,
            countdown::open_countdowns,
            countdown::close_countdowns,
            #[cfg(windows)]
            game_mode::restart_in_game_mode,
            #[cfg(target_os = "macos")]
            desktop::set_macos_input,
        ])
        .on_window_event(|window, event| {
            if window.label() == "main" {
                match event {
                    tauri::WindowEvent::Moved(position) => {
                        desktop::remember_position(window.app_handle(), *position);
                    }
                    tauri::WindowEvent::CloseRequested { .. } => window.app_handle().exit(0),
                    _ => {}
                }
            }
            #[cfg(any(windows, target_os = "macos"))]
            if window.label() == "settings" {
                match event {
                    tauri::WindowEvent::Focused(focused) => {
                        desktop::set_settings_focus(window.app_handle(), *focused);
                    }
                    tauri::WindowEvent::Destroyed => {
                        desktop::set_settings_focus(window.app_handle(), false);
                    }
                    _ => {}
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to build YIERBUBU");
    #[cfg(target_os = "macos")]
    let app = desktop::with_launch_policy(app);
    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen {
            has_visible_windows,
            ..
        } = &event
        {
            if !has_visible_windows || desktop::pet_needs_recovery(app) {
                desktop::focus_existing(app);
            }
        }
        if matches!(event, tauri::RunEvent::Exit) {
            #[cfg(windows)]
            if let Some(input) = app.try_state::<pet_input::PetInput>() {
                input.stop();
            }
            #[cfg(target_os = "macos")]
            pet_input::macos::stop();
            desktop::flush_settings(app);
        }
    });
}
