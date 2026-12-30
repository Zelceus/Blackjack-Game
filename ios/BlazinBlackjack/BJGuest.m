#import "BJGuest.h"
#import "BJIds.h"

typedef NS_ENUM(NSInteger, BJStage) { BJStageIdle, BJStageConnect, BJStageDiscover, BJStageSubscribe, BJStageConnected };

static const NSInteger BJQuickTries = 3;
static const NSTimeInterval BJReportEvery = 0.3;

@implementation BJGuest {
    CBCentralManager *_manager;
    NSMutableDictionary<NSString *, CBPeripheral *> *_seen; // iOS forgets a room unless we hold on to it
    NSMutableDictionary<NSString *, NSDate *> *_reported;
    BOOL _searching;
    CBPeripheral *_target;
    CBCharacteristic *_toHost;
    NSInteger _attempt;
    NSInteger _tries;
    BJStage _stage;
    BOOL _writing;
}

- (instancetype)init {
    self = [super init];
    if (self) {
        _seen = [NSMutableDictionary new];
        _reported = [NSMutableDictionary new];
    }
    return self;
}

- (void)wake {
    if (_manager) return;
    _manager = [[CBCentralManager alloc] initWithDelegate:self queue:nil options:@{CBCentralManagerOptionShowPowerAlertKey: @(NO)}];
}

- (NSString *)state {
    return _manager ? BJStateName(_manager.state) : @"waiting";
}

#pragma mark - Searching

- (void)search:(BOOL)on {
    _searching = on;
    [self wake];
    if (_manager.state != CBManagerStatePoweredOn) return;
    if (on) [self scan];
    else [_manager stopScan];
}

- (void)scan {
    // Every room uses its own identifier, so listen to everything and pick out ours.
    [_manager scanForPeripheralsWithServices:nil options:@{CBCentralManagerScanOptionAllowDuplicatesKey: @(YES)}];
}

- (void)centralManagerDidUpdateState:(CBCentralManager *)manager {
    if (manager.state == CBManagerStatePoweredOn) {
        if (_searching) [self scan];
    } else if (_target) {
        [self fail:@"off" retry:NO];
    }
    [self.listener guestStateChanged];
}

- (void)centralManager:(CBCentralManager *)manager didDiscoverPeripheral:(CBPeripheral *)peripheral advertisementData:(NSDictionary<NSString *, id> *)ad RSSI:(NSNumber *)rssi {
    if (!_searching) return;
    NSMutableArray<NSString *> *uuids = [NSMutableArray new];
    BOOL ours = NO;
    for (CBUUID *u in ad[CBAdvertisementDataServiceUUIDsKey]) {
        NSString *s = [u.UUIDString lowercaseString];
        [uuids addObject:s];
        if ([s hasPrefix:BJRoomMark]) ours = YES;
    }
    if (!ours) return;
    NSString *room = peripheral.identifier.UUIDString;
    NSDate *last = _reported[room];
    if (last && -[last timeIntervalSinceNow] < BJReportEvery) return;
    if (_reported.count > 200) {
        [_reported removeAllObjects];
        [_seen removeAllObjects];
    }
    _reported[room] = [NSDate date];
    _seen[room] = peripheral;

    // An Android host puts the rest of the name in the company field, after a two-byte 0xFFFF.
    NSString *text = nil;
    NSData *company = ad[CBAdvertisementDataManufacturerDataKey];
    if (company.length > 2) {
        const uint8_t *b = company.bytes;
        if (b[0] == 0xFF && b[1] == 0xFF) {
            text = [[NSString alloc] initWithData:[company subdataWithRange:NSMakeRange(2, company.length - 2)] encoding:NSUTF8StringEncoding];
        }
    }
    [self.listener found:room uuids:uuids name:ad[CBAdvertisementDataLocalNameKey] text:text signal:rssi];
}

#pragma mark - Connecting

- (void)connect:(NSString *)room attempt:(NSInteger)attempt {
    [self hangUp];
    _attempt = attempt;
    _tries = 0;
    CBPeripheral *peripheral = _seen[room];
    if (!peripheral || _manager.state != CBManagerStatePoweredOn) {
        [self.listener hostDown:room attempt:attempt why:@"unknown"];
        return;
    }
    _target = peripheral;
    [self open];
}

- (void)open {
    if (!_target) return;
    _tries++;
    _target.delegate = self;
    // iOS itself never gives up on a connection, so we do.
    [self enter:BJStageConnect allow:10];
    [_manager connectPeripheral:_target options:nil];
}

- (void)enter:(BJStage)stage allow:(NSTimeInterval)seconds {
    _stage = stage;
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(overdue) object:nil];
    if (seconds > 0) [self performSelector:@selector(overdue) withObject:nil afterDelay:seconds];
}

- (void)overdue {
    [self fail:@"timeout" retry:_stage != BJStageConnect];
}

- (void)fail:(NSString *)why retry:(BOOL)retry {
    CBPeripheral *peripheral = _target;
    NSInteger tries = _tries;
    [self hangUp];
    if (!peripheral) return;
    if (retry && tries < BJQuickTries) {
        _target = peripheral;
        [self performSelector:@selector(open) withObject:nil afterDelay:0.35 * tries];
        return;
    }
    [self.listener hostDown:peripheral.identifier.UUIDString attempt:_attempt why:why];
}

- (void)hangUp {
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(overdue) object:nil];
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(open) object:nil];
    CBPeripheral *old = _target;
    _target = nil;
    _toHost = nil;
    _writing = NO;
    _stage = BJStageIdle;
    if (old && _manager.state == CBManagerStatePoweredOn) [_manager cancelPeripheralConnection:old];
}

- (BOOL)isTarget:(NSString *)host {
    return _target && [_target.identifier.UUIDString isEqualToString:host];
}

- (void)centralManager:(CBCentralManager *)manager didConnectPeripheral:(CBPeripheral *)peripheral {
    if (peripheral != _target || _stage != BJStageConnect) return;
    [self enter:BJStageDiscover allow:9];
    [peripheral discoverServices:@[BJService()]];
}

- (void)centralManager:(CBCentralManager *)manager didFailToConnectPeripheral:(CBPeripheral *)peripheral error:(NSError *)error {
    if (peripheral == _target) [self fail:@"connect" retry:YES];
}

- (void)centralManager:(CBCentralManager *)manager didDisconnectPeripheral:(CBPeripheral *)peripheral error:(NSError *)error {
    if (peripheral != _target || _stage == BJStageIdle) return;
    if (_stage == BJStageConnected) [self fail:@"lost" retry:NO];
    else [self fail:@"dropped" retry:YES];
}

#pragma mark - CBPeripheralDelegate

- (void)peripheral:(CBPeripheral *)peripheral didDiscoverServices:(NSError *)error {
    if (peripheral != _target || _stage != BJStageDiscover) return;
    for (CBService *s in peripheral.services) {
        if (![s.UUID isEqual:BJService()]) continue;
        [peripheral discoverCharacteristics:@[BJToHost(), BJToGuest()] forService:s];
        return;
    }
    [self fail:@"service" retry:YES];
}

- (void)peripheral:(CBPeripheral *)peripheral didDiscoverCharacteristicsForService:(CBService *)service error:(NSError *)error {
    if (peripheral != _target || _stage != BJStageDiscover) return;
    CBCharacteristic *fromHost = nil;
    for (CBCharacteristic *c in service.characteristics) {
        if ([c.UUID isEqual:BJToHost()]) _toHost = c;
        if ([c.UUID isEqual:BJToGuest()]) fromHost = c;
    }
    if (!_toHost || !fromHost) {
        [self fail:@"service" retry:YES];
        return;
    }
    [self enter:BJStageSubscribe allow:6];
    [peripheral setNotifyValue:YES forCharacteristic:fromHost];
}

- (void)peripheral:(CBPeripheral *)peripheral didUpdateNotificationStateForCharacteristic:(CBCharacteristic *)c error:(NSError *)error {
    if (peripheral != _target || _stage != BJStageSubscribe) return;
    if (error || !c.isNotifying) {
        [self fail:@"subscribe" retry:YES];
        return;
    }
    [self enter:BJStageConnected allow:0];
    // The "without response" limit is one real packet; the other one hides slow multi-part writes.
    NSUInteger room = MIN([peripheral maximumWriteValueLengthForType:CBCharacteristicWriteWithoutResponse], BJMaxValue);
    [self.listener hostUp:peripheral.identifier.UUIDString attempt:_attempt room:room];
}

- (void)peripheral:(CBPeripheral *)peripheral didUpdateValueForCharacteristic:(CBCharacteristic *)c error:(NSError *)error {
    if (peripheral != _target || _stage != BJStageConnected || error || !c.value) return;
    [self.listener heard:c.value from:peripheral.identifier.UUIDString];
}

- (void)peripheral:(CBPeripheral *)peripheral didModifyServices:(NSArray<CBService *> *)gone {
    if (peripheral != _target || _stage != BJStageConnected) return;
    for (CBService *s in gone) {
        if ([s.UUID isEqual:BJService()]) {
            [self fail:@"lost" retry:NO]; // the host closed its room
            return;
        }
    }
}

- (void)send:(NSData *)data {
    if (!_target) return;
    if (_stage != BJStageConnected || _writing) {
        [self.listener sentTo:_target.identifier.UUIDString ok:NO];
        return;
    }
    _writing = YES;
    [_target writeValue:data forCharacteristic:_toHost type:CBCharacteristicWriteWithResponse];
}

- (void)peripheral:(CBPeripheral *)peripheral didWriteValueForCharacteristic:(CBCharacteristic *)c error:(NSError *)error {
    if (peripheral != _target || !_writing) return;
    _writing = NO;
    [self.listener sentTo:peripheral.identifier.UUIDString ok:error == nil];
}

@end
