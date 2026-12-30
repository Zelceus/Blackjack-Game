#import <Foundation/Foundation.h>

@protocol BJRadioOut <NSObject>
/// Something for the game, as a dictionary ready to become JSON.
- (void)event:(NSDictionary *)event;
@end

/// The phone's half of web/src/net/radio.js: takes the game's Bluetooth commands and reports back
/// events. Speaks exactly the same language as BleRadio.java on Android. Main thread only.
@interface BJRadio : NSObject
@property (nonatomic, weak) id<BJRadioOut> out;
/// Returns NO for a command that isn't about Bluetooth.
- (BOOL)command:(NSDictionary *)command;
@end
