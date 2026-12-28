//! 用 macOS 定位服务判断桌宠窗外该画哪座城市。坐标只在内存里换算成城市 id，不保存、不上传。

use std::sync::OnceLock;

use tauri::AppHandle;

/// 已经画好的城市场景：(id, 纬度, 经度, 半径 km)。id 要和前端 `SceneId` 一致。
const SCENES: [(&str, f64, f64, f64); 18] = [
    ("singapore", 1.3521, 103.8198, 60.0),
    ("bali", -8.4095, 115.1889, 80.0),
    ("shanghai", 31.2304, 121.4737, 80.0),
    ("beijing", 39.9042, 116.4074, 80.0),
    ("hongkong", 22.3193, 114.1694, 40.0),
    ("tokyo", 35.6762, 139.6503, 80.0),
    ("sydney", -33.8688, 151.2093, 80.0),
    ("paris", 48.8566, 2.3522, 60.0),
    ("sanfrancisco", 37.7749, -122.4194, 80.0),
    ("xian", 34.3416, 108.9398, 80.0),
    ("nanjing", 32.0603, 118.7969, 80.0),
    // 半径小一点，别把南京禄口机场一带也算进来。
    ("maanshan", 31.6704, 118.5063, 30.0),
    ("changbaishan", 42.0056, 128.0550, 100.0),
    ("zermatt", 46.0207, 7.7491, 40.0),
    ("geneva", 46.2044, 6.1432, 50.0),
    ("lucerne", 47.0502, 8.3093, 50.0),
    ("phuket", 7.8804, 98.3923, 80.0),
    ("kualalumpur", 3.1390, 101.6869, 70.0),
];

static APP: OnceLock<AppHandle> = OnceLock::new();

pub enum LocationResult {
    /// 定位成功；None 表示附近没有画好的城市。
    Found(Option<&'static str>),
    /// 用户拒绝、受限或暂时定位失败，前端按时区推测。
    Unavailable,
}

#[cfg(target_os = "macos")]
extern "C" {
    fn pet_request_location();
}

pub fn request(app: &AppHandle) {
    let _ = APP.set(app.clone());
    #[cfg(target_os = "macos")]
    {
        // CoreLocation 需要在带 run loop 的主线程上创建。
        let _ = app.run_on_main_thread(|| unsafe { pet_request_location() });
    }
    #[cfg(not(target_os = "macos"))]
    crate::desktop::set_detected_scene(app, LocationResult::Unavailable);
}

#[cfg(target_os = "macos")]
#[no_mangle]
extern "C" fn pet_location_result(latitude: f64, longitude: f64, status: i32) {
    let Some(app) = APP.get() else {
        return;
    };
    let result = if status == 0 {
        LocationResult::Found(nearest_scene(latitude, longitude))
    } else {
        LocationResult::Unavailable
    };
    crate::desktop::set_detected_scene(app, result);
}

fn nearest_scene(latitude: f64, longitude: f64) -> Option<&'static str> {
    SCENES
        .iter()
        .map(|&(id, lat, lon, radius)| (id, distance_km(latitude, longitude, lat, lon), radius))
        .filter(|&(_, distance, radius)| distance <= radius)
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(id, _, _)| id)
}

fn distance_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let (lat1, lat2) = (lat1.to_radians(), lat2.to_radians());
    let dlat = lat2 - lat1;
    let dlon = (lon2 - lon1).to_radians();
    let a = (dlat / 2.0).sin().powi(2) + lat1.cos() * lat2.cos() * (dlon / 2.0).sin().powi(2);
    6371.0 * 2.0 * a.sqrt().asin()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_coordinates_to_drawn_cities() {
        assert_eq!(nearest_scene(1.2834, 103.8607), Some("singapore")); // Marina Bay
        assert_eq!(nearest_scene(1.4927, 103.7414), Some("singapore")); // Johor Bahru is close enough
        assert_eq!(nearest_scene(-8.7467, 115.1671), Some("bali")); // Ngurah Rai airport
        assert_eq!(nearest_scene(-8.8291, 115.0849), Some("bali")); // Uluwatu
        assert_eq!(nearest_scene(31.2397, 121.4998), Some("shanghai")); // The Bund
        assert_eq!(nearest_scene(22.2783, 114.1747), Some("hongkong")); // Wan Chai
        assert_eq!(nearest_scene(37.3382, -121.8863), Some("sanfrancisco")); // San Jose
        assert_eq!(nearest_scene(34.4471, 108.7516), Some("xian")); // Xianyang airport
        assert_eq!(nearest_scene(32.0584, 118.8481), Some("nanjing")); // Sun Yat-sen Mausoleum
        assert_eq!(nearest_scene(31.7420, 118.8620), Some("nanjing")); // Nanjing Lukou airport
        assert_eq!(nearest_scene(31.6480, 118.4560), Some("maanshan")); // Caishiji
        assert_eq!(nearest_scene(31.5710, 118.4980), Some("maanshan")); // Dangtu
        assert_eq!(nearest_scene(42.0670, 127.6020), Some("changbaishan")); // Changbaishan airport
        assert_eq!(nearest_scene(45.9766, 7.6585), Some("zermatt")); // Matterhorn
        assert_eq!(nearest_scene(46.2370, 6.1090), Some("geneva")); // Geneva airport
        assert_eq!(nearest_scene(47.3769, 8.5417), Some("lucerne")); // Zurich is close enough
        assert_eq!(nearest_scene(8.1132, 98.3169), Some("phuket")); // Phuket airport
        assert_eq!(nearest_scene(2.7456, 101.7072), Some("kualalumpur")); // KLIA
        assert_eq!(nearest_scene(51.5074, -0.1278), None); // London, not drawn yet
    }
}
