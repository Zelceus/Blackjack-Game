#import <Foundation/Foundation.h>
#import <CoreBluetooth/CoreBluetooth.h>

// The identifiers both apps use. The Android app has the same ones in BleIds.java.
CBUUID *BJService(void);
/// Guests write here.
CBUUID *BJToHost(void);
/// The host notifies here.
CBUUID *BJToGuest(void);

/// Rooms announce themselves with an identifier that starts like this; see web/src/net/advert.js.
extern NSString *const BJRoomMark;

/// Largest value one Bluetooth attribute can hold.
extern const NSUInteger BJMaxValue;

/// ready, off, blocked, unsupported, or waiting while iOS makes up its mind.
NSString *BJStateName(CBManagerState state);
