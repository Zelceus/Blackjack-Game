#import <Foundation/Foundation.h>
#import <CoreBluetooth/CoreBluetooth.h>

@protocol BJHostListener <NSObject>
- (void)hostStateChanged;
- (void)hosting:(BOOL)ok why:(NSString *)why;
- (void)guestUp:(NSString *)guest room:(NSUInteger)room;
- (void)guestDown:(NSString *)guest;
- (void)heard:(NSData *)data from:(NSString *)guest;
- (void)sentTo:(NSString *)guest ok:(BOOL)ok;
@end

/// The host's side: announces the room and runs the small server that guests connect to.
@interface BJHost : NSObject <CBPeripheralManagerDelegate>
@property (nonatomic, weak) id<BJHostListener> listener;
/// Starts Bluetooth. The first time, iOS asks the player for permission.
- (void)wake;
- (NSString *)state;
/// Open the room, or change what is announced about it.
- (void)announce:(NSString *)uuid text:(NSString *)text;
- (BOOL)hasGuest:(NSString *)guest;
- (void)send:(NSData *)data to:(NSString *)guest;
- (void)drop:(NSString *)guest;
- (void)close;
@end
