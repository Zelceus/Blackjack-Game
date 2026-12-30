#import "BJHost.h"
#import "BJIds.h"

@implementation BJHost {
    CBPeripheralManager *_manager;
    CBMutableCharacteristic *_toGuest;
    NSMutableDictionary<NSString *, CBCentral *> *_guests;
    NSMutableArray<NSArray *> *_queue; // pairs of guest and data
    NSString *_uuid;
    NSString *_text;
    BOOL _open;
    BOOL _serviceReady;
}

- (instancetype)init {
    self = [super init];
    if (self) {
        _guests = [NSMutableDictionary new];
        _queue = [NSMutableArray new];
    }
    return self;
}

- (void)wake {
    if (_manager) return;
    // A nil queue means every callback arrives on the main thread.
    _manager = [[CBPeripheralManager alloc] initWithDelegate:self queue:nil options:@{CBPeripheralManagerOptionShowPowerAlertKey: @(NO)}];
}

- (NSString *)state {
    return _manager ? BJStateName(_manager.state) : @"waiting";
}

- (void)announce:(NSString *)uuid text:(NSString *)text {
    _uuid = [uuid copy];
    _text = [text copy];
    _open = YES;
    [self wake];
    if (_manager.state != CBManagerStatePoweredOn) {
        [self.listener hosting:NO why:[self state]];
        return;
    }
    if (_serviceReady) [self advertise];
    else [self addService];
}

- (void)addService {
    if (_toGuest) return; // on its way already
    CBMutableCharacteristic *toHost = [[CBMutableCharacteristic alloc] initWithType:BJToHost()
                                                                         properties:CBCharacteristicPropertyWrite | CBCharacteristicPropertyWriteWithoutResponse
                                                                              value:nil
                                                                        permissions:CBAttributePermissionsWriteable];
    _toGuest = [[CBMutableCharacteristic alloc] initWithType:BJToGuest()
                                                  properties:CBCharacteristicPropertyNotify
                                                       value:nil
                                                 permissions:CBAttributePermissionsReadable];
    CBMutableService *service = [[CBMutableService alloc] initWithType:BJService() primary:YES];
    service.characteristics = @[toHost, _toGuest];
    [_manager addService:service];
}

- (void)advertise {
    if (_manager.isAdvertising) [_manager stopAdvertising];
    NSMutableDictionary *ad = [NSMutableDictionary new];
    ad[CBAdvertisementDataServiceUUIDsKey] = @[[CBUUID UUIDWithString:_uuid]];
    if (_text.length) ad[CBAdvertisementDataLocalNameKey] = _text;
    [_manager startAdvertising:ad];
}

- (BOOL)hasGuest:(NSString *)guest {
    return _guests[guest] != nil;
}

- (void)send:(NSData *)data to:(NSString *)guest {
    [_queue addObject:@[guest, data]];
    [self pump];
}

- (void)pump {
    while (_queue.count) {
        NSArray *next = _queue[0];
        NSString *guest = next[0];
        CBCentral *central = _guests[guest];
        BOOL ok = NO;
        if (central && _toGuest) {
            // When iOS has no room it says no, and calls peripheralManagerIsReadyToUpdateSubscribers: later.
            if (![_manager updateValue:next[1] forCharacteristic:_toGuest onSubscribedCentrals:@[central]]) return;
            ok = YES;
        }
        [_queue removeObjectAtIndex:0];
        [self.listener sentTo:guest ok:ok];
    }
}

/// iPhones cannot hang up on a guest, so this only stops listening; the guest has been told to leave.
- (void)drop:(NSString *)guest {
    [_guests removeObjectForKey:guest];
}

- (void)close {
    _open = NO;
    _serviceReady = NO;
    _toGuest = nil;
    [_guests removeAllObjects];
    [_queue removeAllObjects];
    if (_manager.state != CBManagerStatePoweredOn) return;
    [_manager stopAdvertising];
    [_manager removeAllServices];
}

- (void)guestGone:(NSString *)guest {
    if (!_guests[guest]) return;
    [_guests removeObjectForKey:guest];
    [self.listener guestDown:guest];
}

#pragma mark - CBPeripheralManagerDelegate

- (void)peripheralManagerDidUpdateState:(CBPeripheralManager *)manager {
    if (manager.state == CBManagerStatePoweredOn) {
        if (_open) {
            [manager removeAllServices];
            [self addService];
        }
    } else {
        _serviceReady = NO;
        _toGuest = nil;
        [_queue removeAllObjects];
        for (NSString *guest in [_guests allKeys]) [self guestGone:guest];
        if (_open) [self.listener hosting:NO why:[self state]];
    }
    [self.listener hostStateChanged];
}

- (void)peripheralManager:(CBPeripheralManager *)manager didAddService:(CBService *)service error:(NSError *)error {
    if (error) {
        _toGuest = nil;
        [self.listener hosting:NO why:@"service"];
        return;
    }
    if (!_open || !_toGuest) return;
    _serviceReady = YES;
    [self advertise];
}

- (void)peripheralManagerDidStartAdvertising:(CBPeripheralManager *)manager error:(NSError *)error {
    if (_open) [self.listener hosting:(error == nil) why:error ? @"advert" : @""];
}

- (void)peripheralManager:(CBPeripheralManager *)manager central:(CBCentral *)central didSubscribeToCharacteristic:(CBCharacteristic *)characteristic {
    if (!_open || ![characteristic.UUID isEqual:BJToGuest()]) return;
    NSString *guest = central.identifier.UUIDString;
    _guests[guest] = central;
    [manager setDesiredConnectionLatency:CBPeripheralManagerConnectionLatencyLow forCentral:central];
    [self.listener guestUp:guest room:MIN(central.maximumUpdateValueLength, BJMaxValue)];
}

- (void)peripheralManager:(CBPeripheralManager *)manager central:(CBCentral *)central didUnsubscribeFromCharacteristic:(CBCharacteristic *)characteristic {
    [self guestGone:central.identifier.UUIDString];
}

- (void)peripheralManager:(CBPeripheralManager *)manager didReceiveReadRequest:(CBATTRequest *)request {
    [manager respondToRequest:request withResult:CBATTErrorReadNotPermitted];
}

- (void)peripheralManager:(CBPeripheralManager *)manager didReceiveWriteRequests:(NSArray<CBATTRequest *> *)requests {
    // iOS wants one answer for the whole batch, given to its first request.
    [manager respondToRequest:requests[0] withResult:CBATTErrorSuccess];
    for (CBATTRequest *r in requests) {
        NSString *guest = r.central.identifier.UUIDString;
        if (r.value && r.offset == 0 && [r.characteristic.UUID isEqual:BJToHost()] && _guests[guest]) {
            [self.listener heard:r.value from:guest];
        }
    }
}

- (void)peripheralManagerIsReadyToUpdateSubscribers:(CBPeripheralManager *)manager {
    [self pump];
}

@end
