#import <Foundation/Foundation.h>
#import <CoreBluetooth/CoreBluetooth.h>

@protocol BJGuestListener <NSObject>
- (void)guestStateChanged;
- (void)found:(NSString *)room uuids:(NSArray<NSString *> *)uuids name:(NSString *)name text:(NSString *)text signal:(NSNumber *)signal;
- (void)hostUp:(NSString *)host attempt:(NSInteger)attempt room:(NSUInteger)room;
- (void)hostDown:(NSString *)host attempt:(NSInteger)attempt why:(NSString *)why;
- (void)heard:(NSData *)data from:(NSString *)host;
- (void)sentTo:(NSString *)host ok:(BOOL)ok;
@end

/// The joining side: looks for rooms, and holds the connection to the one that was picked.
@interface BJGuest : NSObject <CBCentralManagerDelegate, CBPeripheralDelegate>
@property (nonatomic, weak) id<BJGuestListener> listener;
/// Starts Bluetooth. The first time, iOS asks the player for permission.
- (void)wake;
- (NSString *)state;
- (void)search:(BOOL)on;
/// Connect to a room that was found. `attempt` comes back with every answer about it.
- (void)connect:(NSString *)room attempt:(NSInteger)attempt;
- (BOOL)isTarget:(NSString *)host;
- (void)send:(NSData *)data;
- (void)hangUp;
@end
