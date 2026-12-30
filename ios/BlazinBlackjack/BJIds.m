#import "BJIds.h"

NSString *const BJRoomMark = @"b14c4a21-";
const NSUInteger BJMaxValue = 512;

CBUUID *BJService(void) {
    return [CBUUID UUIDWithString:@"b6e8c26c-941e-4a64-8f99-eed930f3a7ab"];
}

CBUUID *BJToHost(void) {
    return [CBUUID UUIDWithString:@"945cbaca-7d9d-419b-a637-531d3a222d90"];
}

CBUUID *BJToGuest(void) {
    return [CBUUID UUIDWithString:@"62eede92-264e-4188-adf0-c6d611031b70"];
}

NSString *BJStateName(CBManagerState state) {
    switch (state) {
        case CBManagerStatePoweredOn:
            return @"ready";
        case CBManagerStatePoweredOff:
            return @"off";
        case CBManagerStateUnauthorized:
            return @"blocked"; // on iPhone only the Settings app can undo a refusal
        case CBManagerStateUnsupported:
            return @"unsupported";
        default:
            return @"waiting";
    }
}
