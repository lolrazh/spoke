// A separate process from the clipboard helper. Normal mode emits only bounded
// terms. Explicit debug mode can emit local text and images. No network access.
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <Vision/Vision.h>
#import <NaturalLanguage/NaturalLanguage.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#include <stdatomic.h>
static atomic_uint captureGeneration;
// A full window of text. At 4000 a busy terminal or editor lost its lower
// half, the part being talked about. Name tagging of this much text takes
// about 25 ms.
static const NSUInteger TextLimit = 16000;

static id Attribute(AXUIElementRef element, CFStringRef key) {
    if (!element) return nil;
    AXUIElementSetMessagingTimeout(element, 0.015f);
    CFTypeRef value = NULL;
    if (AXUIElementCopyAttributeValue(element, key, &value) != kAXErrorSuccess) return nil;
    return CFBridgingRelease(value);
}

static BOOL Protected(AXUIElementRef element) {
    return [Attribute(element, kAXSubroleAttribute) isEqual:@"AXSecureTextField"] ||
           [Attribute(element, CFSTR("AXProtectedContent")) isEqual:@YES];
}

static CGRect ElementFrame(AXUIElementRef element) {
    id position = Attribute(element, kAXPositionAttribute);
    id size = Attribute(element, kAXSizeAttribute);
    CGPoint p = CGPointZero;
    CGSize s = CGSizeZero;
    if (position && CFGetTypeID((__bridge CFTypeRef)position) == AXValueGetTypeID())
        AXValueGetValue((__bridge AXValueRef)position, kAXValueCGPointType, &p);
    if (size && CFGetTypeID((__bridge CFTypeRef)size) == AXValueGetTypeID())
        AXValueGetValue((__bridge AXValueRef)size, kAXValueCGSizeType, &s);
    return (CGRect){p, s};
}

// Names joined by hyphens (nemotron-dictation-trial) are branches, folders and
// packages, but most hyphenated text on a screen is ordinary English
// (double-click, speech-to-text). Keep one only with proof that it is a name:
// three or more parts, or a place in a path. A part such as "to" marks a phrase.
static NSArray<NSValue *> *HyphenNames(NSString *text) {
    static NSRegularExpression *pattern;
    static NSSet<NSString *> *phraseWords;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        pattern = [NSRegularExpression regularExpressionWithPattern:@"(?<![\\p{L}0-9_-])\\p{L}[\\p{L}0-9]*(?:-[\\p{L}0-9]+){1,4}(?![\\p{L}0-9_-])" options:0 error:nil];
        phraseWords = [NSSet setWithArray:[@"a an and as at by for from in is no not of off on or out per than the then to up versus vs with" componentsSeparatedByString:@" "]];
    });
    NSMutableArray<NSValue *> *found = [NSMutableArray array];
    NSCharacterSet *letters = NSCharacterSet.letterCharacterSet;
    for (NSTextCheckingResult *match in [pattern matchesInString:text options:0 range:NSMakeRange(0, text.length)]) {
        NSRange range = match.range;
        NSArray<NSString *> *parts = [[text substringWithRange:range] componentsSeparatedByString:@"-"];
        BOOL inPath = (range.location > 0 && [text characterAtIndex:range.location - 1] == '/') ||
            (NSMaxRange(range) < text.length && [text characterAtIndex:NSMaxRange(range)] == '/');
        BOOL name = parts.count >= 3 || inPath;
        for (NSString *part in parts) {
            BOOL word = [part rangeOfCharacterFromSet:letters].location != NSNotFound;
            if (word && (part.length < 2 || [phraseWords containsObject:part.lowercaseString])) name = NO;
        }
        if (name) [found addObject:[NSValue valueWithRange:range]];
    }
    return found;
}

static NSArray<NSString *> *ExtractNames(NSString *text, NSMutableDictionary *trace) {
    if (text.length > TextLimit) text = [text substringToIndex:TextLimit];
    NSArray<NSValue *> *hyphenNames = HyphenNames(text);
    // A piece of a hyphen name is not a name of its own.
    BOOL (^insideHyphenName)(NSRange) = ^BOOL(NSRange range) {
        for (NSValue *name in hyphenNames) if (NSLocationInRange(range.location, name.rangeValue)) return YES;
        return NO;
    };
    NSMutableArray<NSString *> *names = [NSMutableArray array];
    NSMutableArray<NSString *> *tagged = [NSMutableArray array];
    NSMutableArray<NSString *> *identifiers = [NSMutableArray array];
    NSMutableArray<NSString *> *acronyms = [NSMutableArray array];
    NSMutableSet *seen = [NSMutableSet set];
    NSMutableArray *tags = trace ? [NSMutableArray array] : nil;
    NSMutableArray *rules = trace ? [NSMutableArray array] : nil;
    void (^add)(NSString *) = ^(NSString *name) {
        name = [name stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        if (name.length < 2 || name.length > 80 || names.count >= 24 || [seen containsObject:name.lowercaseString]) return;
        [seen addObject:name.lowercaseString];
        [names addObject:name];
    };
    NLTagger *tagger = [[NLTagger alloc] initWithTagSchemes:@[NLTagSchemeNameType]];
    tagger.string = text;
    [tagger enumerateTagsInRange:NSMakeRange(0, text.length) unit:NLTokenUnitWord
                         scheme:NLTagSchemeNameType
                        options:NLTaggerOmitWhitespace | NLTaggerOmitPunctuation | NLTaggerJoinNames
                     usingBlock:^(NLTag tag, NSRange range, BOOL *stop) {
        BOOL selected = [tag isEqual:NLTagPersonalName] || [tag isEqual:NLTagPlaceName] || [tag isEqual:NLTagOrganizationName];
        if (tags && tags.count < 256) [tags addObject:@{@"text": [text substringWithRange:range], @"tag": tag ?: @"Other", @"selected": @(selected)}];
        if (selected && tagged.count < 128 && !insideHyphenName(range)) [tagged addObject:[text substringWithRange:range]];
    }];
    // NLTagger does not reliably know product names and code symbols. Keep
    // distinctive mixed-case identifiers, acronyms, and letter/digit product names.
    // NLTagger labels DFlash2 as OtherWord. Require a capital letter so units
    // such as 32px and ordinary lowercase tokens do not become product hints.
    // Names joined by underscores (collect_hits, FORMS_WEBHOOK_URL) are code
    // in any casing. An underscore counts as a word character, so the other
    // patterns cannot match a piece of one.
    NSRegularExpression *tokens = [NSRegularExpression regularExpressionWithPattern:@"\\b(?:[\\p{L}][\\p{L}0-9]*(?:_[\\p{L}0-9]+)+|[\\p{Lu}]{2,12}|[\\p{L}]*\\p{Ll}\\p{Lu}[\\p{L}]*[0-9]*|[\\p{Lu}]{2,}[\\p{Ll}][\\p{L}]*|\\p{Lu}[\\p{L}]*[0-9]+|[A-Z]{2,}[0-9]+[a-z]+|[A-Z][A-Z0-9]*[0-9][A-Z0-9]*)\\b" options:0 error:nil];
    // Hyphen names and the other identifiers keep the order they have on screen.
    NSMutableArray<NSValue *> *matches = [hyphenNames mutableCopy];
    for (NSTextCheckingResult *match in [tokens matchesInString:text options:0 range:NSMakeRange(0, text.length)])
        if (!insideHyphenName(match.range)) [matches addObject:[NSValue valueWithRange:match.range]];
    [matches sortUsingComparator:^NSComparisonResult(NSValue *a, NSValue *b) {
        return [@(a.rangeValue.location) compare:@(b.rangeValue.location)];
    }];
    for (NSValue *match in matches) {
        NSString *term = [text substringWithRange:match.rangeValue];
        if ([@[@"KB", @"MB", @"GB", @"TB", @"PX"] containsObject:term]) continue;
        BOOL acronym = [term isEqual:term.uppercaseString] && ![term containsString:@"_"] && ![term containsString:@"-"] && [term rangeOfCharacterFromSet:NSCharacterSet.decimalDigitCharacterSet].location == NSNotFound;
        [(acronym ? acronyms : identifiers) addObject:term];
        if (rules.count < 128) [rules addObject:term];
    }
    // Read the entire bounded text before applying the limit. Distinctive
    // identifiers near the bottom must not lose to 24 earlier generic names.
    for (NSString *term in identifiers) add(term);
    for (NSString *term in tagged) add(term);
    for (NSString *term in acronyms) add(term);
    if (trace) { trace[@"text"] = text; trace[@"appleTags"] = tags; trace[@"identifierRuleMatches"] = rules; trace[@"selectedTerms"] = names; trace[@"maxTerms"] = @24; }
    return names;
}

NSArray<NSString *> *SpokeContextNames(NSString *text) { return ExtractNames(text, nil); }

// A name count is not evidence that Accessibility exposed the page. Only a
// fully readable large text area can satisfy coverage without an image.
static BOOL CoversWindow(CGRect textFrame, CGRect windowFrame, BOOL complete) {
    if (!complete || CGRectIsEmpty(windowFrame)) return NO;
    CGRect overlap = CGRectIntersection(textFrame, windowFrame);
    return !CGRectIsNull(overlap) && overlap.size.width * overlap.size.height >=
        windowFrame.size.width * windowFrame.size.height * 0.8;
}

static NSString *BoundedText(AXUIElementRef element, BOOL *complete) {
    *complete = NO;
    id count = Attribute(element, kAXNumberOfCharactersAttribute);
    NSString *role = Attribute(element, kAXRoleAttribute);
    id visible = Attribute(element, kAXVisibleCharacterRangeAttribute);
    CFRange range;
    if (visible && CFGetTypeID((__bridge CFTypeRef)visible) == AXValueGetTypeID() &&
        AXValueGetValue((__bridge AXValueRef)visible, kAXValueCFRangeType, &range) &&
        range.location >= 0 && range.length >= 0) {
        BOOL bounded = range.length <= (CFIndex)TextLimit;
        range.length = MIN(range.length, (CFIndex)TextLimit);
        AXValueRef parameter = AXValueCreate(kAXValueCFRangeType, &range);
        CFTypeRef result = NULL;
        AXUIElementCopyParameterizedAttributeValue(element, kAXStringForRangeParameterizedAttribute, parameter, &result);
        CFRelease(parameter);
        id value = CFBridgingRelease(result);
        if ([value isKindOfClass:NSString.class] && [value length] <= TextLimit) {
            *complete = bounded && [value length] == range.length;
            return value;
        }
    }
    if ([count isKindOfClass:NSNumber.class] && ([count longLongValue] < 0 || [count longLongValue] > (long long)TextLimit)) return @"";
    if (![count isKindOfClass:NSNumber.class] && ![role isEqual:@"AXStaticText"]) return @"";
    id value = Attribute(element, kAXValueAttribute);
    if (![value isKindOfClass:NSString.class]) return @"";
    *complete = [count isKindOfClass:NSNumber.class] && [value length] == [count unsignedIntegerValue] && [value length] <= TextLimit;
    return [value substringToIndex:MIN([value length], TextLimit)];
}

static NSString *AXContext(AXUIElementRef focus, AXUIElementRef window, BOOL canCapture, BOOL *coversContent, NSMutableDictionary *trace) {
    NSMutableString *text = [NSMutableString string];
    NSMutableArray *queue = [NSMutableArray array];
    NSMutableSet *seen = [NSMutableSet set];
    CGRect windowFrame = ElementFrame(window);
    if (focus) [queue addObject:(__bridge id)focus];
    if (window) [queue addObject:(__bridge id)window];
    // With local OCR available, a short AX pass finds focused document text
    // without spending the capture budget walking browser chrome. Without
    // screen permission, retain the larger budget for the only usable source.
    CFAbsoluteTime deadline = CFAbsoluteTimeGetCurrent() + (canCapture ? 0.04 : 0.12);
    *coversContent = NO;
    NSUInteger visited = 0;
    for (NSUInteger index = 0; index < queue.count && text.length < TextLimit; index++) {
        if (CFAbsoluteTimeGetCurrent() > deadline || visited >= 192) break;
        id object = queue[index];
        if ([seen containsObject:object]) continue;
        [seen addObject:object]; visited++;
        AXUIElementRef element = (__bridge AXUIElementRef)object;
        if (Protected(element)) continue;
        CGRect frame = ElementFrame(element);
        if (!CGRectIsEmpty(frame) && !CGRectIsEmpty(windowFrame) && !CGRectIntersectsRect(frame, windowFrame)) continue;
        BOOL complete = NO;
        NSString *part = BoundedText(element, &complete);
        if (part.length) {
            if ([Attribute(element, kAXRoleAttribute) isEqual:@"AXTextArea"] &&
                CoversWindow(frame, windowFrame, complete) && text.length + part.length <= TextLimit) *coversContent = YES;
            [text appendString:[part substringToIndex:MIN(part.length, TextLimit - text.length)]];
            if (text.length < TextLimit) [text appendString:@"\n"];
            if (*coversContent) break;
        }
        if (queue.count < 256) {
            id children = Attribute(element, kAXVisibleChildrenAttribute);
            if (![children isKindOfClass:NSArray.class]) children = Attribute(element, kAXChildrenAttribute);
            if ([children isKindOfClass:NSArray.class])
                [queue addObjectsFromArray:[children subarrayWithRange:NSMakeRange(0, MIN([children count], 256 - queue.count))]];
        }
    }
    if (trace) { trace[@"visitedNodes"] = @(visited); trace[@"coversContent"] = @(*coversContent); }
    return text;
}

// Keep all visible window content when it fits the pixel budget. Never shrink
// a whole window to the old 960x360 crop. Oversized windows are explicitly capped.
static CGRect WindowCrop(CGRect window, CGRect displays, CGFloat scale) {
    CGRect visible = CGRectIntersection(window, displays);
    if (CGRectIsNull(visible) || CGRectIsEmpty(visible)) return CGRectZero;
    double ratio = MIN(1, sqrt(8000000.0 / (visible.size.width * visible.size.height * scale * scale)));
    CGSize size = CGSizeMake(floor(visible.size.width * ratio), floor(visible.size.height * ratio));
    return CGRectMake(CGRectGetMidX(visible) - window.origin.x - size.width / 2,
                      CGRectGetMidY(visible) - window.origin.y - size.height / 2, size.width, size.height);
}

static NSArray *MergeNames(NSArray *first, NSArray *second) {
    NSMutableArray *result = [NSMutableArray array];
    NSMutableSet *seen = [NSMutableSet set];
    for (NSString *name in [first arrayByAddingObjectsFromArray:second]) {
        if (![seen containsObject:name.lowercaseString] && result.count < 24) {
            [seen addObject:name.lowercaseString]; [result addObject:name];
        }
    }
    return result;
}

// Fast mode misreads small text ("commands" as "coThMands"), and the misreads
// look like code names, so they crowd out real terms and can replace correct
// words. Accurate mode reads the same pixels correctly in about the same
// time, but its first request after a cold system cache can take a minute
// while the model compiles. Use it only after a background request finished.
static atomic_bool accurateReady;

// Returns nil when the request itself failed, so the caller can tell a
// failed read from a screen without names.
static NSArray *RecognizeAt(CGImageRef image, BOOL accurate, NSMutableDictionary *trace) {
    VNRecognizeTextRequest *request = [VNRecognizeTextRequest new];
    request.recognitionLevel = accurate ? VNRequestTextRecognitionLevelAccurate : VNRequestTextRecognitionLevelFast;
    request.usesLanguageCorrection = NO;
    request.preferBackgroundProcessing = YES;
    VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:image options:@{}];
    NSError *error = nil;
    if (![handler performRequests:@[request] error:&error]) {
        if (trace) trace[@"ocrError"] = @{@"mode": accurate ? @"accurate" : @"fast", @"description": error.localizedDescription ?: @"unknown"};
        return nil;
    }
    NSMutableString *text = [NSMutableString string];
    NSMutableArray *lines = trace ? [NSMutableArray array] : nil;
    for (VNRecognizedTextObservation *observation in request.results) {
        VNRecognizedText *candidate = [observation topCandidates:1].firstObject;
        if (candidate && lines.count < 128) [lines addObject:@{@"text": candidate.string, @"confidence": @(candidate.confidence), @"accepted": @(candidate.confidence >= 0.5), @"bounds": @[@(observation.boundingBox.origin.x), @(observation.boundingBox.origin.y), @(observation.boundingBox.size.width), @(observation.boundingBox.size.height)]}];
        if (candidate.confidence < 0.5 || !candidate.string) continue;
        if (text.length + candidate.string.length > TextLimit) break;
        [text appendFormat:@"%@\n", candidate.string];
    }
    if (trace) { trace[@"ocrLines"] = lines; trace[@"ocrMode"] = accurate ? @"accurate" : @"fast"; trace[@"confidenceThreshold"] = @0.5; trace[@"boundsOrigin"] = @"bottom-left-normalized"; }
    return ExtractNames(text, trace);
}

// Fixed text, drawn here. Reads no screen. A blank image would stop at text
// detection and never load the recognition model.
static CGImageRef CreateFixtureImage(NSString *text, NSInteger width, NSInteger height, CGFloat fontSize) {
    NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:width pixelsHigh:height bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
    NSGraphicsContext *context = [NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];
    if (!context) return NULL;
    [NSGraphicsContext saveGraphicsState];
    [NSGraphicsContext setCurrentContext:context];
    [[NSColor whiteColor] setFill]; NSRectFill(NSMakeRect(0, 0, width, height));
    [text drawInRect:NSMakeRect(24, 24, width - 48, height - 48) withAttributes:@{NSFontAttributeName: [NSFont systemFontOfSize:fontSize], NSForegroundColorAttributeName: NSColor.blackColor}];
    [NSGraphicsContext restoreGraphicsState];
    return CGImageRetain(bitmap.CGImage);
}

static void ReportAccurateFailure(void) { puts("{\"event\":\"accurate-failed\"}"); fflush(stdout); }

// Runs apart from the capture queue: a capture never waits for this, it uses
// fast mode until this finishes. Only the capture daemon calls this, so the
// failure report goes to the app.
static void WarmAccurateRecognition(void) {
    static atomic_flag started = ATOMIC_FLAG_INIT;
    if (atomic_flag_test_and_set(&started)) return;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        @autoreleasepool {
            CGImageRef image = CreateFixtureImage(@"Review collect_hits in TypeScript.", 640, 96, 21);
            if (!image) return;
            NSArray *terms = RecognizeAt(image, YES, nil);
            CGImageRelease(image);
            if (terms.count) atomic_store(&accurateReady, true);
            else ReportAccurateFailure();
        }
    });
}

// macOS deletes its compiled recognition model when the disk runs low, also
// while this process runs. Every accurate request then fails, and only a new
// process compiles the model again. Read this screenshot in fast mode, stay
// in fast mode, and tell the app so it can start a new worker.
static NSArray *Recognize(CGImageRef image, NSMutableDictionary *trace) {
    if (atomic_load(&accurateReady)) {
        NSArray *terms = RecognizeAt(image, YES, trace);
        if (terms) return terms;
        if (atomic_exchange(&accurateReady, false)) ReportAccurateFailure();
    }
    return RecognizeAt(image, NO, trace) ?: @[];
}

// A separate debug event follows the normal result. PNG encoding cannot delay
// delivery of the vocabulary used by dictation. Only explicit test runs do this.
static void DebugReply(NSString *identifier, NSMutableDictionary *trace, CGImageRef image) {
    if (!trace) return;
    trace[@"id"] = identifier; trace[@"event"] = @"debug";
    if (image) {
        NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithCGImage:image];
        NSData *png = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
        if (png.length <= 2800000) trace[@"png"] = [png base64EncodedStringWithOptions:0];
        else trace[@"imageStatus"] = @"too-large";
    }
    NSData *json = [NSJSONSerialization dataWithJSONObject:trace options:0 error:nil];
    if (json) { printf("%s\n", [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding].UTF8String); fflush(stdout); }
}

static void Reply(NSString *identifier, NSArray *terms, NSString *source, NSString *status, CFAbsoluteTime start) {
    NSDictionary *result = @{ @"id": identifier, @"terms": terms, @"source": source,
                              @"status": status, @"ms": @((CFAbsoluteTimeGetCurrent() - start) * 1000) };
    NSData *json = [NSJSONSerialization dataWithJSONObject:result options:0 error:nil];
    printf("%s\n", [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding].UTF8String);
    fflush(stdout);
}

// Stage-only records remain useful if the bounded worker is terminated.
static void DebugStage(BOOL enabled, NSString *identifier, NSString *stage, CFAbsoluteTime start) {
    if (!enabled) return;
    NSDictionary *record = @{@"event": @"debug-stage", @"id": identifier, @"stage": stage,
                             @"ms": @((CFAbsoluteTimeGetCurrent() - start) * 1000)};
    NSData *json = [NSJSONSerialization dataWithJSONObject:record options:0 error:nil];
    printf("%s\n", [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding].UTF8String);
    fflush(stdout);
}

static CGWindowID TopWindow(pid_t pid) {
    NSArray *windows = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
    for (NSDictionary *entry in windows) {
        if ([entry[(id)kCGWindowOwnerPID] intValue] != pid || [entry[(id)kCGWindowLayer] intValue] != 0) continue;
        CGRect frame;
        if (CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)entry[(id)kCGWindowBounds], &frame) && frame.size.width > 100 && frame.size.height > 80)
            return [entry[(id)kCGWindowNumber] unsignedIntValue];
    }
    return 0;
}

// Tree walking uses a short per-call budget. Identity checks retry a missing
// value once: a busy browser can exceed that budget without changing focus.
static id TargetAttribute(AXUIElementRef element, CFStringRef key) {
    id value = Attribute(element, key);
    if (value) return value;
    AXUIElementSetMessagingTimeout(element, 0.075f);
    CFTypeRef retry = NULL;
    if (AXUIElementCopyAttributeValue(element, key, &retry) != kAXErrorSuccess) return nil;
    return CFBridgingRelease(retry);
}

static BOOL SameTarget(pid_t pid, id window, CGWindowID windowID, NSString **reason) {
    // Browser AXFrontmost can remain true after an app switch. Read the OS
    // active app on the main run loop; idle preparation initializes AppKit
    // before capture so this check does not wait behind its cold startup.
    __block pid_t current;
    dispatch_sync(dispatch_get_main_queue(), ^{ current = NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier; });
    if (current != pid) { *reason = @"target-app-changed"; return NO; }
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    if (!window && windowID && TopWindow(pid) != windowID) { *reason = @"target-window-changed"; CFRelease(app); return NO; }
    id nextFocus = TargetAttribute(app, kAXFocusedUIElementAttribute);
    id nextWindow = TargetAttribute(app, kAXFocusedWindowAttribute);
    CFRelease(app);
    if (window && ![window isEqual:nextWindow]) { *reason = nextWindow ? @"target-window-changed" : @"target-window-unavailable"; return NO; }
    if (nextFocus && Protected((__bridge AXUIElementRef)nextFocus)) { *reason = @"target-protected"; return NO; }
    return YES;
}

static void WatchTarget(NSString *identifier, pid_t pid, id window, CGWindowID windowID, unsigned int generation, dispatch_queue_t queue, CFAbsoluteTime start, BOOL debug) {
    if (atomic_load(&captureGeneration) != generation || CFAbsoluteTimeGetCurrent() - start > 300) return;
    NSString *reason = nil;
    if (!SameTarget(pid, window, windowID, &reason)) {
        DebugStage(debug, identifier, reason, start);
        Reply(identifier, @[], @"none", @"target-changed", start);
        return;
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 500 * NSEC_PER_MSEC), queue, ^{
        @autoreleasepool { WatchTarget(identifier, pid, window, windowID, generation, queue, start, debug); }
    });
}

static void Capture(NSString *identifier, pid_t pid, unsigned int generation, BOOL debug, dispatch_queue_t queue) {
    CFAbsoluteTime start = CFAbsoluteTimeGetCurrent();
    DebugStage(debug, identifier, @"capture-start", start);
    if (atomic_load(&captureGeneration) != generation) return;
    if (pid <= 0 || pid == getppid() || pid == getpid()) { Reply(identifier, @[], @"none", @"own-app", start); return; }
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    id focused = Attribute(app, kAXFocusedUIElementAttribute);
    id window = Attribute(app, kAXFocusedWindowAttribute);
    CFRelease(app);
    AXUIElementRef focus = (__bridge AXUIElementRef)focused;
    if (focus && Protected(focus)) { Reply(identifier, @[], @"none", @"protected", start); return; }
    NSMutableDictionary *trace = debug ? [NSMutableDictionary dictionaryWithDictionary:@{@"pid": @(pid), @"app": [NSRunningApplication runningApplicationWithProcessIdentifier:pid].localizedName ?: @"unknown"}] : nil;
    NSMutableDictionary *axTrace = debug ? [NSMutableDictionary dictionary] : nil;
    BOOL coversContent = NO;
    BOOL canCapture = CGPreflightScreenCaptureAccess();
    // Window metadata and AX traversal are independent. Start metadata lookup
    // now, but take no screenshot unless AX later proves incomplete. The
    // dispatch group publishes the callback values without blocking capture.
    dispatch_group_t inventory = dispatch_group_create();
    __block SCShareableContent *content = nil;
    __block NSError *inventoryError = nil;
    if (canCapture) {
        dispatch_group_enter(inventory);
        [SCShareableContent getShareableContentExcludingDesktopWindows:YES onScreenWindowsOnly:YES completionHandler:^(SCShareableContent *result, NSError *error) {
            content = result;
            inventoryError = error;
            DebugStage(debug, identifier, @"windows-ready", start);
            dispatch_group_leave(inventory);
        }];
    }
    NSString *axText = AXContext(focus, (__bridge AXUIElementRef)window, canCapture, &coversContent, axTrace);
    NSArray *names = ExtractNames(axText, axTrace);
    DebugStage(debug, identifier, @"accessibility-ready", start);
    CGWindowID target = TopWindow(pid);
    if (trace) trace[@"accessibility"] = axTrace;
    NSString *reason = nil;
    if (!SameTarget(pid, window, target, &reason)) { DebugStage(debug, identifier, reason, start); Reply(identifier, @[], @"none", @"target-changed", start); return; }
    if (coversContent) {
        Reply(identifier, names, @"accessibility", @"ready", start);
        trace[@"source"] = @"accessibility";
        DebugReply(identifier, trace, NULL);
        WatchTarget(identifier, pid, window, target, generation, queue, start, debug);
        return;
    }
    if (!canCapture) { Reply(identifier, names, @"accessibility", @"screen-permission", start); DebugReply(identifier, trace, NULL); WatchTarget(identifier, pid, window, target, generation, queue, start, debug); return; }

    // Pin the frontmost on-screen window of this process. Never fall back to
    // another app or the whole display when a window cannot be identified.
    if (!target) { Reply(identifier, names, @"accessibility", @"no-window", start); DebugReply(identifier, trace, NULL); WatchTarget(identifier, pid, window, target, generation, queue, start, debug); return; }
    if (names.count) Reply(identifier, names, @"accessibility", @"partial", start);
    WatchTarget(identifier, pid, window, target, generation, queue, start, debug);
    dispatch_group_notify(inventory, queue, ^{
        SCWindow *selected = nil;
        for (SCWindow *candidate in content.windows) if (candidate.windowID == target) { selected = candidate; break; }
        if (atomic_load(&captureGeneration) != generation) return;
        if (!selected || inventoryError) { Reply(identifier, names, @"accessibility", @"capture-unavailable", start); DebugReply(identifier, trace, NULL); return; }
        CGRect frame = selected.frame;
        // Desktop-independent capture can fail with SCStreamError -3811 on a
        // virtual display. A display filter restricted to this window works
        // there, while still excluding every other window and the desktop.
        SCDisplay *targetDisplay = nil;
        CGFloat largestArea = 0;
        for (SCDisplay *display in content.displays) {
            CGRect visible = CGRectIntersection(frame, display.frame);
            CGFloat area = CGRectIsNull(visible) ? 0 : visible.size.width * visible.size.height;
            if (area > largestArea) { targetDisplay = display; largestArea = area; }
        }
        if (!targetDisplay) { Reply(identifier, names, @"accessibility", @"no-visible-window", start); DebugReply(identifier, trace, NULL); return; }
        SCContentFilter *filter = [[SCContentFilter alloc] initWithDisplay:targetDisplay includingWindows:@[selected]];
        CGFloat scale = MAX(1, MIN(1.5, filter.pointPixelScale));
        CGRect displayBounds = targetDisplay.frame;
        CGRect crop = WindowCrop(frame, displayBounds, scale);
        if (CGRectIsEmpty(crop)) { Reply(identifier, names, @"accessibility", @"no-visible-window", start); DebugReply(identifier, trace, NULL); return; }
        CGSize size = crop.size;
        SCStreamConfiguration *config = [SCStreamConfiguration new];
        config.sourceRect = CGRectOffset(crop, frame.origin.x - displayBounds.origin.x, frame.origin.y - displayBounds.origin.y);
        config.width = (size_t)floor(size.width * scale);
        config.height = (size_t)floor(size.height * scale);
        config.showsCursor = NO;
        config.ignoreShadowsSingleWindow = YES;
        if (trace) {
            trace[@"source"] = @"ocr";
            trace[@"windowFrame"] = @[@(frame.origin.x), @(frame.origin.y), @(frame.size.width), @(frame.size.height)];
            trace[@"cropInWindowPoints"] = @[@(crop.origin.x), @(crop.origin.y), @(crop.size.width), @(crop.size.height)];
            trace[@"pixels"] = @[@(config.width), @(config.height)];
            trace[@"displayID"] = @(targetDisplay.displayID);
            trace[@"captureMethod"] = @"display-window-filter";
            CGRect visible = CGRectIntersection(frame, displayBounds);
            trace[@"pixelBudgetClipped"] = @(crop.size.width < floor(visible.size.width) || crop.size.height < floor(visible.size.height));
        }
        void (^receiveImage)(CGImageRef, NSError *) = ^(CGImageRef image, NSError *captureError) {
            DebugStage(debug, identifier, @"screenshot-ready", start);
            if (atomic_load(&captureGeneration) != generation) return;
            if (!image || captureError) {
                if (trace && captureError) trace[@"captureError"] = @{@"domain": captureError.domain, @"code": @(captureError.code), @"description": captureError.localizedDescription};
                Reply(identifier, names, @"accessibility", @"capture-failed", start);
                DebugReply(identifier, trace, NULL);
                return;
            }
            CGImageRetain(image);
            dispatch_async(queue, ^{
                @autoreleasepool {
                    if (atomic_load(&captureGeneration) != generation) { CGImageRelease(image); return; }
                    DebugStage(debug, identifier, @"ocr-start", start);
                    NSMutableDictionary *ocrTrace = debug ? [NSMutableDictionary dictionary] : nil;
                    NSArray *terms = MergeNames(Recognize(image, ocrTrace), names);
                    DebugStage(debug, identifier, @"ocr-ready", start);
                    if (trace) trace[@"ocr"] = ocrTrace;
                    if (atomic_load(&captureGeneration) != generation) { CGImageRelease(image); return; }
                    NSString *reason = nil;
                    BOOL valid = SameTarget(pid, window, target, &reason);
                    if (!valid) DebugStage(debug, identifier, reason, start);
                    Reply(identifier, valid ? terms : @[], @"ocr", valid ? @"ready" : @"target-changed", start);
                    DebugReply(identifier, trace, image);
                    CGImageRelease(image);
                    // The window watcher started before asynchronous OCR.
                }
            });
        };
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
        // The screenshot-specific API avoids the stream configuration path
        // on newer macOS. Keep the same window filter and readable pixels.
        if (@available(macOS 26.0, *)) {
            SCScreenshotConfiguration *screenshot = [SCScreenshotConfiguration new];
            screenshot.sourceRect = config.sourceRect;
            screenshot.width = config.width;
            screenshot.height = config.height;
            screenshot.showsCursor = NO;
            screenshot.ignoreShadows = YES;
            screenshot.includeChildWindows = NO;
            screenshot.dynamicRange = SCScreenshotDynamicRangeSDR;
            if (trace) trace[@"screenshotAPI"] = @"screenshot";
            [SCScreenshotManager captureScreenshotWithFilter:filter configuration:screenshot completionHandler:^(SCScreenshotOutput *output, NSError *error) {
                receiveImage(output.sdrImage, error);
            }];
            return;
        }
#endif
        if (trace) trace[@"screenshotAPI"] = @"image";
        [SCScreenshotManager captureImageWithFilter:filter configuration:config completionHandler:receiveImage];
    });
}

int SpokeContextDaemon(void) {
    dispatch_queue_t queue = dispatch_queue_create("com.spoke.local-context", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_UTILITY, 0));
    WarmAccurateRecognition();
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        char *line = NULL; size_t capacity = 0; ssize_t length;
        while ((length = getline(&line, &capacity, stdin)) > 0) {
            @autoreleasepool {
                if (length > 1024) break;
                NSDictionary *request = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:line length:length] options:0 error:nil];
                if (![request isKindOfClass:NSDictionary.class]) continue;
                if ([request[@"command"] isEqual:@"warm"]) {
                    // ScreenCaptureKit lazily initializes AppKit and display
                    // metadata. Prepare that runtime without reading screen
                    // text, enumerating windows, or capturing any pixels.
                    unsigned int generation = atomic_load(&captureGeneration);
                    dispatch_group_t preparation = dispatch_group_create();
                    dispatch_group_async(preparation, dispatch_get_main_queue(), ^{ [NSApplication sharedApplication]; });
                    dispatch_group_async(preparation, queue, ^{
                        @autoreleasepool {
                            // A capture that arrived before this work started
                            // takes priority over optional synthetic warmup.
                            if (atomic_load(&captureGeneration) != generation) return;
                            CGColorSpaceRef color = CGColorSpaceCreateDeviceRGB();
                            CGContextRef context = CGBitmapContextCreate(NULL, 64, 32, 8, 256, color, (CGBitmapInfo)kCGImageAlphaPremultipliedLast);
                            if (context) {
                                CGImageRef image = CGBitmapContextCreateImage(context);
                                if (image) { Recognize(image, nil); CGImageRelease(image); }
                                CGContextRelease(context);
                            }
                            CGColorSpaceRelease(color);
                            // A blank image does not exercise NLTagger's name
                            // model. Load it with fixed, non-user text too.
                            ExtractNames(@"Meet Priyanka Sharma at OpenAI in Bengaluru.", nil);
                        }
                    });
                    dispatch_group_notify(preparation, queue, ^{
                        if (atomic_load(&captureGeneration) != generation) return;
                        puts("{\"event\":\"warm-ready\"}"); fflush(stdout);
                    });
                } else if ([request[@"command"] isEqual:@"cancel"]) {
                    atomic_fetch_add(&captureGeneration, 1);
                } else if ([request[@"command"] isEqual:@"capture"] && [request[@"id"] isKindOfClass:NSString.class]) {
                    unsigned int generation = atomic_fetch_add(&captureGeneration, 1) + 1;
                    NSString *identifier = request[@"id"];
                    BOOL debug = [request[@"debug"] isEqual:@YES];
                    dispatch_async(dispatch_get_main_queue(), ^{
                        pid_t pid = NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
                        dispatch_async(queue, ^{ @autoreleasepool { Capture(identifier, pid, generation, debug, queue); } });
                    });
                }
            }
        }
        free(line); exit(0);
    });
    CFRunLoopRun();
    return 0;
}

// Reproducible local performance probe. Uses a synthetic image only; it does
// not request permissions or capture a screen. Includes OCR and name tagging.
int SpokeContextBenchmark(BOOL debug) {
    @autoreleasepool {
        NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:1440 pixelsHigh:540 bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
        [NSGraphicsContext saveGraphicsState];
        [NSGraphicsContext setCurrentContext:[NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap]];
        [[NSColor whiteColor] setFill]; NSRectFill(NSMakeRect(0, 0, 1440, 540));
        NSString *fixture = debug ? @"Use DFlash2 for this project.\nReview TypeScript and OpenAI." : @"Meeting with Priyanka Sharma in Bengaluru.\nReview OpenAI and TypeScript with Microsoft.\nThe project uses GraphQL and PostgreSQL.\nSend the proposal to Acme Labs.";
        [fixture drawInRect:NSMakeRect(36, 36, 1368, 468) withAttributes:@{NSFontAttributeName: [NSFont systemFontOfSize:21], NSForegroundColorAttributeName: NSColor.blackColor}];
        [NSGraphicsContext restoreGraphicsState];
        if (debug) {
            NSMutableDictionary *ocr = [NSMutableDictionary dictionary];
            Recognize(bitmap.CGImage, ocr);
            NSMutableDictionary *trace = [NSMutableDictionary dictionaryWithDictionary:@{@"synthetic": @YES, @"app": @"Synthetic DFlash2 fixture", @"source": @"ocr", @"ocr": ocr, @"windowFrame": @[@0, @0, @960, @360], @"cropInWindowPoints": @[@0, @0, @960, @360], @"pixels": @[@1440, @540]}];
            DebugReply(@"synthetic-dflash2", trace, bitmap.CGImage);
            return 0;
        }
        NSMutableArray *times = [NSMutableArray array];
        NSArray *terms = @[];
        for (int i = 0; i < 11; i++) {
            CFAbsoluteTime start = CFAbsoluteTimeGetCurrent();
            terms = Recognize(bitmap.CGImage, nil);
            [times addObject:@((CFAbsoluteTimeGetCurrent() - start) * 1000)];
        }
        NSData *json = [NSJSONSerialization dataWithJSONObject:@{@"fixturePixels": @[@1440, @540], @"ocrAndNamesMs": times, @"names": terms} options:0 error:nil];
        puts([[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding].UTF8String);
        return terms.count ? 0 : 1;
    }
}

int SpokeContextAnalyzeText(void) {
    @autoreleasepool {
        // Offline replay only. Never interprets input as commands or file paths.
        char bytes[20001]; size_t length = fread(bytes, 1, 20000, stdin);
        NSString *text = [[NSString alloc] initWithBytes:bytes length:length encoding:NSUTF8StringEncoding];
        if (!text) return 1;
        NSMutableDictionary *trace = [NSMutableDictionary dictionary];
        ExtractNames(text, trace);
        DebugReply(@"analysis", trace, NULL);
        return 0;
    }
}
