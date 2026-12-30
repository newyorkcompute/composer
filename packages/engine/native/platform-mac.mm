#import <Cocoa/Cocoa.h>

#include <stdexcept>

#include "platform.h"

@interface ComposerWindowDelegate : NSObject <NSWindowDelegate>
@property(nonatomic) std::function<void()>* onClose;
@end

@implementation ComposerWindowDelegate
- (BOOL)windowShouldClose:(NSWindow*)window {
  // The owner closes it, after taking the plugin's view out.
  dispatch_async(dispatch_get_main_queue(), ^{
    if (!self.onClose) return;
    // Closing destroys the function itself, so it runs from a copy.
    const auto onClose = *self.onClose;
    onClose();
  });
  return NO;
}
@end

namespace composer {

vst3::Factory* openPluginModule(const std::string& path) {
  NSURL* url = [NSURL fileURLWithPath:@(path.c_str())];
  CFBundleRef bundle = CFBundleCreate(nullptr, (__bridge CFURLRef)url);
  if (!bundle) throw std::runtime_error("no plugin there");
  CFErrorRef error = nullptr;
  if (!CFBundleLoadExecutableAndReturnError(bundle, &error)) {
    NSError* problem = (__bridge_transfer NSError*)error;
    NSString* reason = problem.localizedDescription ?: @"the plugin can't be loaded";
    if (problem.code == NSExecutableArchitectureMismatchError) throw WrongProcessor(reason.UTF8String);
    throw std::runtime_error(reason.UTF8String);
  }
  using Entry = bool (*)(CFBundleRef);
  using GetFactory = vst3::Factory* (*)();
  const auto entry =
      reinterpret_cast<Entry>(CFBundleGetFunctionPointerForName(bundle, CFSTR("bundleEntry")));
  const auto getFactory = reinterpret_cast<GetFactory>(
      CFBundleGetFunctionPointerForName(bundle, CFSTR("GetPluginFactory")));
  if (!entry || !getFactory || !entry(bundle)) throw std::runtime_error("not a VST3 plugin");
  return getFactory();
}

namespace {

class MacPluginWindow : public PluginWindow, private vst3::Frame {
 public:
  MacPluginWindow(vst3::View* view, const std::string& title, std::function<void()> onClose)
      : view_(view), onClose_(std::move(onClose)) {
    vst3::Rect size{0, 0, 600, 400};
    view_->getSize(&size);
    window_ = [[NSWindow alloc]
        initWithContentRect:NSMakeRect(0, 0, size.right - size.left, size.bottom - size.top)
                  styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable
                    backing:NSBackingStoreBuffered
                      defer:NO];
    window_.releasedWhenClosed = NO;
    window_.title = @(title.c_str());
    // Stays above Composer while it is used, as in other music programs.
    window_.level = NSFloatingWindowLevel;
    window_.hidesOnDeactivate = NO;
    delegate_ = [ComposerWindowDelegate new];
    delegate_.onClose = &onClose_;
    window_.delegate = delegate_;
    view_->setFrame(this);
    if (view_->attached((__bridge void*)window_.contentView, "NSView") != vst3::OK) {
      view_->release();
      throw std::runtime_error("the plugin's window did not open");
    }
    [window_ center];
    bringToFront();
  }

  ~MacPluginWindow() override {
    view_->setFrame(nullptr);
    view_->removed();
    view_->release();
    window_.delegate = nil;
    delegate_.onClose = nullptr;
    [window_ close];
  }

  void bringToFront() override {
    [NSApp activateIgnoringOtherApps:YES];
    [window_ makeKeyAndOrderFront:nil];
  }

 private:
  vst3::Result queryInterface(const vst3::Id id, void** object) override {
    const bool isKnown = vst3::Frame::ID.is(id) || vst3::Unknown::ID.is(id);
    *object = isKnown ? static_cast<vst3::Frame*>(this) : nullptr;
    return isKnown ? vst3::OK : vst3::NO_INTERFACE;
  }
  // The window outlives the view, so there is nothing to count.
  uint32_t addRef() override { return 1; }
  uint32_t release() override { return 1; }

  vst3::Result resizeView(vst3::View* view, vst3::Rect* size) override {
    const NSRect old = window_.frame;
    NSRect frame = [window_
        frameRectForContentRect:NSMakeRect(0, 0, size->right - size->left, size->bottom - size->top)];
    frame.origin = NSMakePoint(old.origin.x, NSMaxY(old) - frame.size.height);
    [window_ setFrame:frame display:YES];
    return view->onSize(size);
  }

  vst3::View* view_;
  std::function<void()> onClose_;
  NSWindow* window_;
  ComposerWindowDelegate* delegate_;
};

}  // namespace

std::unique_ptr<PluginWindow> openPluginWindow(
    vst3::View* view, const std::string& title, std::function<void()> onClose) {
  if (view->isPlatformTypeSupported("NSView") != vst3::OK) {
    view->release();
    throw std::runtime_error("the plugin has no window for macOS");
  }
  return std::make_unique<MacPluginWindow>(view, title, std::move(onClose));
}

void runMainLoop(std::function<void()> tick) {
  @autoreleasepool {
    [NSApplication sharedApplication];
    // Keeps macOS from slowing the engine down, as it has no window most of the time.
    const id activity = [NSProcessInfo.processInfo
        beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep | NSActivityLatencyCritical
                          reason:@"Playing music"];
    // No icon in the Dock. It only has the windows of plugins.
    [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
    NSTimer* timer = [NSTimer timerWithTimeInterval:0.016 repeats:YES block:^(NSTimer*) { tick(); }];
    // Also while the user drags a knob or a window.
    [NSRunLoop.mainRunLoop addTimer:timer forMode:NSRunLoopCommonModes];
    [NSApp run];
    [timer invalidate];
    [NSProcessInfo.processInfo endActivity:activity];
  }
}

void endMainLoop() {
  [NSApp stop:nil];
  // `stop` takes effect after the next event.
  [NSApp postEvent:[NSEvent otherEventWithType:NSEventTypeApplicationDefined
                                      location:NSZeroPoint
                                 modifierFlags:0
                                     timestamp:0
                                  windowNumber:0
                                       context:nil
                                       subtype:0
                                         data1:0
                                         data2:0]
           atStart:YES];
}

void letPluginsCatchUp() {
  @autoreleasepool {
    CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.1, false);
  }
}

void runOnMain(const std::function<void()>& work) {
  dispatch_sync(dispatch_get_main_queue(), ^{ @autoreleasepool { work(); } });
}

}  // namespace composer
