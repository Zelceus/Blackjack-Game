"""Writes BlazinBlackjack.xcodeproj. Only needed if source files are added or removed."""
import hashlib, os
NAME='BlazinBlackjack'
os.chdir(os.path.dirname(os.path.abspath(__file__)))
ident=lambda s: hashlib.sha1(s.encode()).hexdigest()[:24].upper()
files=sorted(f for f in os.listdir(NAME) if f.endswith(('.h','.m')))
kinds={'.h':'sourcecode.c.h','.m':'sourcecode.c.objc'}
refs=[]; builds=[]; group=[]; sources=[]; resources=[]
for f in files:
    r=ident('ref'+f); group.append((r,f))
    refs.append(f'\t\t{r} /* {f} */ = {{isa = PBXFileReference; fileEncoding = 4; lastKnownFileType = {kinds[os.path.splitext(f)[1]]}; path = {f}; sourceTree = "<group>"; }};')
    if f.endswith('.m'):
        b=ident('build'+f); sources.append((b,f)); builds.append(f'\t\t{b} /* {f} in Sources */ = {{isa = PBXBuildFile; fileRef = {r} /* {f} */; }};')
for f,k in (('Assets.xcassets','folder.assetcatalog'),('Game','folder'),('LaunchScreen.storyboard','file.storyboard')):
    r=ident('ref'+f); group.append((r,f)); refs.append(f'\t\t{r} /* {f} */ = {{isa = PBXFileReference; lastKnownFileType = {k}; path = {f}; sourceTree = "<group>"; }};')
    b=ident('build'+f); resources.append((b,f)); builds.append(f'\t\t{b} /* {f} in Resources */ = {{isa = PBXBuildFile; fileRef = {r} /* {f} */; }};')
r=ident('refInfo'); group.append((r,'Info.plist')); refs.append(f'\t\t{r} /* Info.plist */ = {{isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; }};')
app=ident('app'); refs.append(f'\t\t{app} /* {NAME}.app */ = {{isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = {NAME}.app; sourceTree = BUILT_PRODUCTS_DIR; }};')
nl='\n'
lst=lambda items,suffix='': nl.join(f'\t\t\t\t{i} /* {n}{suffix} */,' for i,n in items)
P={k:ident(k) for k in ('project','root','groupApp','groupProducts','target','sourcesPhase','frameworksPhase','resourcesPhase','cfgP','cfgT','pDebug','pRelease','tDebug','tRelease')}
common='''				ALWAYS_SEARCH_USER_PATHS = NO;
				CLANG_ANALYZER_NONNULL = YES;
				CLANG_ENABLE_MODULES = YES;
				CLANG_ENABLE_OBJC_ARC = YES;
				CLANG_ENABLE_OBJC_WEAK = YES;
				CLANG_WARN_BOOL_CONVERSION = YES;
				CLANG_WARN_CONSTANT_CONVERSION = YES;
				CLANG_WARN_EMPTY_BODY = YES;
				CLANG_WARN_ENUM_CONVERSION = YES;
				CLANG_WARN_INT_CONVERSION = YES;
				CLANG_WARN_UNREACHABLE_CODE = YES;
				COPY_PHASE_STRIP = NO;
				ENABLE_STRICT_OBJC_MSGSEND = YES;
				ENABLE_USER_SCRIPT_SANDBOXING = YES;
				GCC_C_LANGUAGE_STANDARD = gnu17;
				GCC_NO_COMMON_BLOCKS = YES;
				GCC_WARN_UNINITIALIZED_AUTOS = YES_AGGRESSIVE;
				GCC_WARN_UNUSED_VARIABLE = YES;
				IPHONEOS_DEPLOYMENT_TARGET = 15.0;
				SDKROOT = iphoneos;
'''
target='''				ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;
				CODE_SIGN_STYLE = Automatic;
				CURRENT_PROJECT_VERSION = 5;
				GENERATE_INFOPLIST_FILE = NO;
				INFOPLIST_FILE = %s/Info.plist;
				LD_RUNPATH_SEARCH_PATHS = (
					"$(inherited)",
					"@executable_path/Frameworks",
				);
				MARKETING_VERSION = 1.3.1;
				PRODUCT_BUNDLE_IDENTIFIER = app.blazinblackjack;
				PRODUCT_NAME = "$(TARGET_NAME)";
				SUPPORTED_PLATFORMS = "iphoneos iphonesimulator";
				TARGETED_DEVICE_FAMILY = "1,2";
''' % NAME
cfg=lambda i,n,body: f'\t\t{i} /* {n} */ = {{\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {{\n{body}\t\t\t}};\n\t\t\tname = {n};\n\t\t}};'
dbg=common+'''				DEBUG_INFORMATION_FORMAT = dwarf;
				ENABLE_TESTABILITY = YES;
				GCC_DYNAMIC_NO_PIC = NO;
				GCC_OPTIMIZATION_LEVEL = 0;
				ONLY_ACTIVE_ARCH = YES;
'''
rel=common+'''				DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";
				ENABLE_NS_ASSERTIONS = NO;
				VALIDATE_PRODUCT = YES;
'''
text=f'''// !$*UTF8*$!
{{
	archiveVersion = 1;
	classes = {{
	}};
	objectVersion = 56;
	objects = {{

/* Begin PBXBuildFile section */
{nl.join(builds)}
/* End PBXBuildFile section */

/* Begin PBXFileReference section */
{nl.join(refs)}
/* End PBXFileReference section */

/* Begin PBXFrameworksBuildPhase section */
		{P['frameworksPhase']} /* Frameworks */ = {{
			isa = PBXFrameworksBuildPhase;
			buildActionMask = 2147483647;
			files = (
			);
			runOnlyForDeploymentPostprocessing = 0;
		}};
/* End PBXFrameworksBuildPhase section */

/* Begin PBXGroup section */
		{P['root']} = {{
			isa = PBXGroup;
			children = (
				{P['groupApp']} /* {NAME} */,
				{P['groupProducts']} /* Products */,
			);
			sourceTree = "<group>";
		}};
		{P['groupApp']} /* {NAME} */ = {{
			isa = PBXGroup;
			children = (
{lst(group)}
			);
			path = {NAME};
			sourceTree = "<group>";
		}};
		{P['groupProducts']} /* Products */ = {{
			isa = PBXGroup;
			children = (
				{app} /* {NAME}.app */,
			);
			name = Products;
			sourceTree = "<group>";
		}};
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
		{P['target']} /* {NAME} */ = {{
			isa = PBXNativeTarget;
			buildConfigurationList = {P['cfgT']} /* Build configuration list for PBXNativeTarget "{NAME}" */;
			buildPhases = (
				{P['sourcesPhase']} /* Sources */,
				{P['frameworksPhase']} /* Frameworks */,
				{P['resourcesPhase']} /* Resources */,
			);
			buildRules = (
			);
			dependencies = (
			);
			name = {NAME};
			productName = {NAME};
			productReference = {app} /* {NAME}.app */;
			productType = "com.apple.product-type.application";
		}};
/* End PBXNativeTarget section */

/* Begin PBXProject section */
		{P['project']} /* Project object */ = {{
			isa = PBXProject;
			attributes = {{
				BuildIndependentTargetsInParallel = 1;
				LastUpgradeCheck = 1600;
				TargetAttributes = {{
					{P['target']} = {{
						CreatedOnToolsVersion = 16.0;
					}};
				}};
			}};
			buildConfigurationList = {P['cfgP']} /* Build configuration list for PBXProject "{NAME}" */;
			compatibilityVersion = "Xcode 14.0";
			developmentRegion = en;
			hasScannedForEncodings = 0;
			knownRegions = (
				en,
				Base,
			);
			mainGroup = {P['root']};
			productRefGroup = {P['groupProducts']} /* Products */;
			projectDirPath = "";
			projectRoot = "";
			targets = (
				{P['target']} /* {NAME} */,
			);
		}};
/* End PBXProject section */

/* Begin PBXResourcesBuildPhase section */
		{P['resourcesPhase']} /* Resources */ = {{
			isa = PBXResourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
{lst(resources,' in Resources')}
			);
			runOnlyForDeploymentPostprocessing = 0;
		}};
/* End PBXResourcesBuildPhase section */

/* Begin PBXSourcesBuildPhase section */
		{P['sourcesPhase']} /* Sources */ = {{
			isa = PBXSourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
{lst(sources,' in Sources')}
			);
			runOnlyForDeploymentPostprocessing = 0;
		}};
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
{cfg(P['pDebug'],'Debug',dbg)}
{cfg(P['pRelease'],'Release',rel)}
{cfg(P['tDebug'],'Debug',target)}
{cfg(P['tRelease'],'Release',target)}
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
		{P['cfgP']} /* Build configuration list for PBXProject "{NAME}" */ = {{
			isa = XCConfigurationList;
			buildConfigurations = (
				{P['pDebug']} /* Debug */,
				{P['pRelease']} /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		}};
		{P['cfgT']} /* Build configuration list for PBXNativeTarget "{NAME}" */ = {{
			isa = XCConfigurationList;
			buildConfigurations = (
				{P['tDebug']} /* Debug */,
				{P['tRelease']} /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		}};
/* End XCConfigurationList section */
	}};
	rootObject = {P['project']} /* Project object */;
}}
'''
open(f'{NAME}.xcodeproj/project.pbxproj','w').write(text)
ref=f'''<BuildableReference
            BuildableIdentifier = "primary"
            BlueprintIdentifier = "{P['target']}"
            BuildableName = "{NAME}.app"
            BlueprintName = "{NAME}"
            ReferencedContainer = "container:{NAME}.xcodeproj">
         </BuildableReference>'''
open(f'{NAME}.xcodeproj/xcshareddata/xcschemes/{NAME}.xcscheme','w').write(f'''<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion = "1600" version = "1.7">
   <BuildAction parallelizeBuildables = "YES" buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry buildForTesting = "YES" buildForRunning = "YES" buildForProfiling = "YES" buildForArchiving = "YES" buildForAnalyzing = "YES">
         {ref}
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <LaunchAction buildConfiguration = "Debug" selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB" launchStyle = "0" useCustomWorkingDirectory = "NO" ignoresPersistentStateOnLaunch = "NO" debugDocumentVersioning = "YES" debugServiceExtension = "internal" allowLocationSimulation = "YES">
      <BuildableProductRunnable runnableDebuggingMode = "0">
         {ref}
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction buildConfiguration = "Release" shouldUseLaunchSchemeArgsEnv = "YES" savedToolIdentifier = "" useCustomWorkingDirectory = "NO" debugDocumentVersioning = "YES">
      <BuildableProductRunnable runnableDebuggingMode = "0">
         {ref}
      </BuildableProductRunnable>
   </ProfileAction>
   <AnalyzeAction buildConfiguration = "Debug"/>
   <ArchiveAction buildConfiguration = "Release" revealArchiveInOrganizer = "YES"/>
</Scheme>
''')
print('wrote', NAME+'.xcodeproj', len(files), 'source files')
