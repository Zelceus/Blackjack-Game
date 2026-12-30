#import "BJSceneDelegate.h"
#import "BJGameViewController.h"

@implementation BJSceneDelegate

- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    if (![scene isKindOfClass:[UIWindowScene class]]) return;
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = [BJGameViewController new];
    [self.window makeKeyAndVisible];
}

@end
