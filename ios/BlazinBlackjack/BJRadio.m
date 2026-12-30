#import "BJRadio.h"
#import "BJGuest.h"
#import "BJHost.h"

@interface BJRadio () <BJHostListener, BJGuestListener>
@end

@implementation BJRadio {
    BJHost *_host;
    BJGuest *_guest;
    NSString *_role;       // the multiplayer screen that is open: host or join
    CBCentralManager *_alert; // only for iOS's own "turn on Bluetooth" message
}

- (instancetype)init {
    self = [super init];
    if (self) {
        _host = [BJHost new];
        _host.listener = self;
        _guest = [BJGuest new];
        _guest.listener = self;
    }
    return self;
}

- (BOOL)command:(NSDictionary *)c {
    NSString *name = c[@"c"];
    if ([name isEqual:@"prepare"]) {
        [self prepare:c[@"role"] ask:[c[@"ask"] boolValue]];
    } else if ([name isEqual:@"host"]) {
        [_host announce:c[@"uuid"] text:c[@"tail"] ?: @""];
    } else if ([name isEqual:@"unhost"]) {
        [_host close];
    } else if ([name isEqual:@"scan"]) {
        [_guest search:[c[@"on"] boolValue]];
    } else if ([name isEqual:@"connect"]) {
        [_guest connect:c[@"id"] attempt:[c[@"k"] integerValue]];
    } else if ([name isEqual:@"drop"]) {
        if ([_guest isTarget:c[@"id"]]) [_guest hangUp];
        [_host drop:c[@"id"]];
    } else if ([name isEqual:@"send"]) {
        NSString *to = c[@"id"];
        NSData *data = [[NSData alloc] initWithBase64EncodedString:c[@"d"] options:0];
        if (data && [_host hasGuest:to]) [_host send:data to:to];
        else if (data && [_guest isTarget:to]) [_guest send:data];
        else [self sentTo:to ok:NO];
    } else {
        return NO;
    }
    return YES;
}

/// Wakes Bluetooth for one role. The answer may come later, once the player has replied to iOS.
- (void)prepare:(NSString *)role ask:(BOOL)ask {
    _role = [role copy];
    if ([role isEqual:@"host"]) [_host wake];
    else [_guest wake];
    if (ask && [[self state] isEqual:@"off"]) {
        _alert = [[CBCentralManager alloc] initWithDelegate:nil queue:nil options:@{CBCentralManagerOptionShowPowerAlertKey: @(YES)}];
    }
    [self report];
}

- (NSString *)state {
    return [_role isEqual:@"host"] ? [_host state] : [_guest state];
}

- (void)report {
    NSString *state = [self state];
    if (!_role || [state isEqual:@"waiting"]) return;
    [self.out event:@{@"e": @"radio", @"role": _role, @"s": state}];
}

#pragma mark - Events for the game

- (void)hostStateChanged {
    if ([_role isEqual:@"host"]) [self report];
}

- (void)guestStateChanged {
    if ([_role isEqual:@"join"]) [self report];
}

- (void)hosting:(BOOL)ok why:(NSString *)why {
    [self.out event:@{@"e": @"hosting", @"ok": @(ok), @"why": why}];
}

- (void)guestUp:(NSString *)guest room:(NSUInteger)room {
    [self.out event:@{@"e": @"up", @"id": guest, @"size": @(room)}];
}

- (void)guestDown:(NSString *)guest {
    [self.out event:@{@"e": @"down", @"id": guest, @"why": @"lost"}];
}

- (void)found:(NSString *)room uuids:(NSArray<NSString *> *)uuids name:(NSString *)name text:(NSString *)text signal:(NSNumber *)signal {
    [self.out event:@{@"e": @"found", @"id": room, @"u": uuids, @"n": (id)name ?: [NSNull null], @"m": (id)text ?: [NSNull null], @"r": signal}];
}

- (void)hostUp:(NSString *)host attempt:(NSInteger)attempt room:(NSUInteger)room {
    [self.out event:@{@"e": @"up", @"id": host, @"k": @(attempt), @"size": @(room)}];
}

- (void)hostDown:(NSString *)host attempt:(NSInteger)attempt why:(NSString *)why {
    [self.out event:@{@"e": @"down", @"id": host, @"k": @(attempt), @"why": why}];
}

- (void)heard:(NSData *)data from:(NSString *)phone {
    [self.out event:@{@"e": @"data", @"id": phone, @"d": [data base64EncodedStringWithOptions:0]}];
}

- (void)sentTo:(NSString *)phone ok:(BOOL)ok {
    [self.out event:@{@"e": @"sent", @"id": phone, @"ok": @(ok)}];
}

@end
