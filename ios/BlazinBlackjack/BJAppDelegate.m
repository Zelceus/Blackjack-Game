#import "BJAppDelegate.h"
#import "BJGameViewController.h"

@implementation BJAppDelegate

- (UISceneConfiguration *)application:(UIApplication *)application configurationForConnectingSceneSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    return [UISceneConfiguration configurationWithName:@"Table" sessionRole:session.role];
}

// The table itself only turns sideways (see BJGameViewController), but the phone's own camera and photo
// screens stand upright, and iOS closes an app that doesn't allow for that.
- (UIInterfaceOrientationMask)application:(UIApplication *)application supportedInterfaceOrientationsForWindow:(UIWindow *)window {
    return UIInterfaceOrientationMaskAll;
}

@end
