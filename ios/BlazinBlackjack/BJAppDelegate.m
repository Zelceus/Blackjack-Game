#import "BJAppDelegate.h"
#import "BJGameViewController.h"

@implementation BJAppDelegate

- (UISceneConfiguration *)application:(UIApplication *)application configurationForConnectingSceneSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    return [UISceneConfiguration configurationWithName:@"Table" sessionRole:session.role];
}

@end
