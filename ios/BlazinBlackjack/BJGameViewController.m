#import "BJGameViewController.h"
#import <WebKit/WebKit.h>
#import "BJRadio.h"

@interface BJGameViewController () <WKScriptMessageHandler, WKNavigationDelegate, BJRadioOut>
@end

@implementation BJGameViewController {
    WKWebView *_web;
    NSLayoutConstraint *_bottom;
    BJRadio *_radio;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    UIColor *leather = [UIColor colorWithRed:0x2C / 255.0 green:0x11 / 255.0 blue:0x15 / 255.0 alpha:1];
    self.view.backgroundColor = leather;
    _radio = [BJRadio new];
    _radio.out = self;

    WKWebViewConfiguration *configuration = [WKWebViewConfiguration new];
    // So sound can come back by itself after a look at another app.
    configuration.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    [configuration.userContentController addScriptMessageHandler:self name:@"blackjack"];
    _web = [[WKWebView alloc] initWithFrame:self.view.bounds configuration:configuration];
    _web.navigationDelegate = self;
    _web.opaque = NO;
    _web.backgroundColor = leather;
    _web.scrollView.backgroundColor = leather;
    _web.scrollView.scrollEnabled = NO;
    _web.scrollView.bounces = NO;
    _web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    _web.allowsLinkPreview = NO;
    _web.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:_web];
    _bottom = [_web.bottomAnchor constraintEqualToAnchor:self.view.bottomAnchor];
    [NSLayoutConstraint activateConstraints:@[
        [_web.topAnchor constraintEqualToAnchor:self.view.topAnchor],
        [_web.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
        [_web.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
        _bottom,
    ]];

    NSNotificationCenter *center = [NSNotificationCenter defaultCenter];
    [center addObserver:self selector:@selector(keyboardMoved:) name:UIKeyboardWillChangeFrameNotification object:nil];
    [center addObserver:self selector:@selector(shown) name:UIApplicationWillEnterForegroundNotification object:nil];
    [center addObserver:self selector:@selector(hidden) name:UIApplicationDidEnterBackgroundNotification object:nil];
    [self loadGame];
}

- (void)loadGame {
    NSURL *page = [[NSBundle mainBundle] URLForResource:@"index" withExtension:@"html" subdirectory:@"Game"];
    [_web loadFileURL:page allowingReadAccessToURL:[page URLByDeletingLastPathComponent]];
}

#pragma mark - Messages

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![message.body isKindOfClass:[NSString class]]) return;
    NSData *json = [message.body dataUsingEncoding:NSUTF8StringEncoding];
    NSDictionary *command = [NSJSONSerialization JSONObjectWithData:json options:0 error:NULL];
    if (![command isKindOfClass:[NSDictionary class]]) return;
    if ([_radio command:command]) return;
    NSString *name = command[@"c"];
    if ([name isEqual:@"awake"]) {
        [UIApplication sharedApplication].idleTimerDisabled = [command[@"on"] boolValue];
    } else if ([name isEqual:@"settings"]) {
        [[UIApplication sharedApplication] openURL:[NSURL URLWithString:UIApplicationOpenSettingsURLString] options:@{} completionHandler:nil];
    }
    // "hello" and "quit" need nothing here: the page reads the screen edges itself, and iPhones have no back button.
}

- (void)event:(NSDictionary *)event {
    NSData *json = [NSJSONSerialization dataWithJSONObject:event options:0 error:NULL];
    if (!json) return;
    NSString *text = [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding];
    // Wrapping the text in a list lets the JSON writer do the quoting: ["…"] becomes "…".
    NSData *list = [NSJSONSerialization dataWithJSONObject:@[text] options:0 error:NULL];
    NSString *quoted = [[NSString alloc] initWithData:list encoding:NSUTF8StringEncoding];
    quoted = [quoted substringWithRange:NSMakeRange(1, quoted.length - 2)];
    NSString *script = [NSString stringWithFormat:@"window.__fromNative&&window.__fromNative(%@)", quoted];
    [_web evaluateJavaScript:script completionHandler:nil];
}

- (void)shown {
    [self event:@{@"e": @"show"}];
}

- (void)hidden {
    [self event:@{@"e": @"hide"}];
}

#pragma mark - The window

- (void)keyboardMoved:(NSNotification *)note {
    CGRect frame = [note.userInfo[UIKeyboardFrameEndUserInfoKey] CGRectValue];
    CGRect here = [self.view convertRect:frame fromView:nil];
    CGFloat covered = MAX(0, CGRectGetMaxY(self.view.bounds) - CGRectGetMinY(here));
    _bottom.constant = -covered;
    [self.view layoutIfNeeded];
}

- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    decide(action.request.URL.isFileURL ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    [self loadGame]; // iOS reclaimed the page's memory; start over instead of showing a blank screen
}

- (BOOL)prefersStatusBarHidden {
    return YES;
}

- (BOOL)prefersHomeIndicatorAutoHidden {
    return YES;
}

- (UIRectEdge)preferredScreenEdgesDeferringSystemGestures {
    return UIRectEdgeBottom; // the chips sit where the home swipe starts
}

- (UIInterfaceOrientationMask)supportedInterfaceOrientations {
    return UIInterfaceOrientationMaskLandscape;
}

@end
