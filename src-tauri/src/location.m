#import <CoreLocation/CoreLocation.h>
#include <stdbool.h>

// status: 0 = 定位成功, 1 = 用户拒绝或受限, 2 = 暂时无法定位
extern void pet_location_result(double latitude, double longitude, int status);

@interface PetLocator : NSObject <CLLocationManagerDelegate>
@property(nonatomic, strong) CLLocationManager *manager;
@property(nonatomic) BOOL finished;
@end

static PetLocator *activeLocator;

@implementation PetLocator

- (void)start {
    self.manager = [[CLLocationManager alloc] init];
    self.manager.delegate = self;
    // 只需要知道在哪个城市，城市级精度更省电也更保护隐私。
    self.manager.desiredAccuracy = kCLLocationAccuracyThreeKilometers;
    [self handleAuthorization];
}

- (int)authorizationStatus {
    // 不用 @available：老系统上没有实例方法时退回类方法。
    if ([self.manager respondsToSelector:@selector(authorizationStatus)]) {
        return (int)[(id)self.manager authorizationStatus];
    }
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    return (int)[CLLocationManager authorizationStatus];
#pragma clang diagnostic pop
}

- (void)handleAuthorization {
    if (self.finished) return;
    int status = [self authorizationStatus];
    if (status == kCLAuthorizationStatusNotDetermined) {
        if ([self.manager respondsToSelector:@selector(requestWhenInUseAuthorization)]) {
            [self.manager requestWhenInUseAuthorization];
        } else {
            [self.manager startUpdatingLocation];
        }
        return;
    }
    if (status == kCLAuthorizationStatusDenied || status == kCLAuthorizationStatusRestricted) {
        [self finishWithLatitude:0 longitude:0 status:1];
        return;
    }
    [self.manager requestLocation];
}

- (void)finishWithLatitude:(double)latitude longitude:(double)longitude status:(int)status {
    if (self.finished) return;
    self.finished = YES;
    [self.manager stopUpdatingLocation];
    self.manager.delegate = nil;
    pet_location_result(latitude, longitude, status);
    // 在回调栈外释放，避免在 CoreLocation 回调中途销毁 manager。
    dispatch_async(dispatch_get_main_queue(), ^{
        if (activeLocator == self) activeLocator = nil;
    });
}

- (void)locationManagerDidChangeAuthorization:(CLLocationManager *)manager {
    (void)manager;
    [self handleAuthorization];
}

- (void)locationManager:(CLLocationManager *)manager didChangeAuthorizationStatus:(CLAuthorizationStatus)status {
    (void)manager;
    (void)status;
    [self handleAuthorization];
}

- (void)locationManager:(CLLocationManager *)manager didUpdateLocations:(NSArray<CLLocation *> *)locations {
    (void)manager;
    CLLocation *location = locations.lastObject;
    if (!location) return;
    [self finishWithLatitude:location.coordinate.latitude longitude:location.coordinate.longitude status:0];
}

- (void)locationManager:(CLLocationManager *)manager didFailWithError:(NSError *)error {
    (void)manager;
    if (error.domain == kCLErrorDomain && error.code == kCLErrorDenied) {
        [self finishWithLatitude:0 longitude:0 status:1];
    } else {
        [self finishWithLatitude:0 longitude:0 status:2];
    }
}

@end

// 必须在主线程调用；同一时间只跑一次定位。
void pet_request_location(void) {
    if (activeLocator) return;
    activeLocator = [[PetLocator alloc] init];
    [activeLocator start];
}
