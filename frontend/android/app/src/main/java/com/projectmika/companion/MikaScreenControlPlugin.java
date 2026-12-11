package com.projectmika.companion;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.HashMap;
import java.util.Map;

/**
 * Capacitor 6 Bridge Plugin exposing MIKA's system-wide floating overlay and
 * Android Accessibility screen control actions to the web companion frontend.
 */
@CapacitorPlugin(name = "MikaScreenControl")
public class MikaScreenControlPlugin extends Plugin {

    private static final Map<String, String> APP_ALIASES = new HashMap<>();
    static {
        APP_ALIASES.put("youtube", "com.google.android.youtube");
        APP_ALIASES.put("yt", "com.google.android.youtube");
        APP_ALIASES.put("youtube studio", "com.google.android.apps.youtube.creator");
        APP_ALIASES.put("capcut", "com.lemon.lvoverseas");
        APP_ALIASES.put("whatsapp", "com.whatsapp");
        APP_ALIASES.put("instagram", "com.instagram.android");
        APP_ALIASES.put("chrome", "com.android.chrome");
        APP_ALIASES.put("spotify", "com.spotify.music");
        APP_ALIASES.put("settings", "com.android.settings");
    }

    private boolean hasOverlayPermissionInternal() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return Settings.canDrawOverlays(getContext());
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("isAndroid", true);
        ret.put("hasOverlayPermission", hasOverlayPermissionInternal());
        ret.put("overlayActive", MikaFloatingOverlayService.isRunning);
        ret.put("accessibilityEnabled", MikaAccessibilityService.isConnected());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(getContext())) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        JSObject ret = new JSObject();
        ret.put("opened", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        JSObject ret = new JSObject();
        ret.put("opened", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void startOverlay(PluginCall call) {
        if (!hasOverlayPermissionInternal()) {
            call.reject("Grant 'Display over other apps' permission for MIKA first.");
            return;
        }
        Intent svc = new Intent(getContext(), MikaFloatingOverlayService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(svc);
        } else {
            getContext().startService(svc);
        }
        JSObject ret = new JSObject();
        ret.put("overlayActive", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopOverlay(PluginCall call) {
        Intent svc = new Intent(getContext(), MikaFloatingOverlayService.class);
        getContext().stopService(svc);
        JSObject ret = new JSObject();
        ret.put("overlayActive", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void openApp(PluginCall call) {
        String raw = call.getString("packageName", "").trim();
        if (raw.isEmpty()) {
            call.reject("packageName is required.");
            return;
        }
        String pkg = APP_ALIASES.containsKey(raw.toLowerCase())
            ? APP_ALIASES.get(raw.toLowerCase())
            : raw;

        Intent launch = getContext().getPackageManager().getLaunchIntentForPackage(pkg);
        if (launch == null) {
            call.reject("App not installed or not launchable: " + raw);
            return;
        }
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(launch);
        JSObject ret = new JSObject();
        ret.put("launched", pkg);
        call.resolve(ret);
    }

    @PluginMethod
    public void getScreenText(PluginCall call) {
        MikaAccessibilityService svc = MikaAccessibilityService.getInstance();
        if (svc == null) {
            call.reject("Enable MIKA Screen Control in Android Accessibility Settings first.");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("summary", svc.getVisibleScreenSummary());
        call.resolve(ret);
    }

    @PluginMethod
    public void tapText(PluginCall call) {
        MikaAccessibilityService svc = MikaAccessibilityService.getInstance();
        if (svc == null) {
            call.reject("Accessibility service not enabled.");
            return;
        }
        String text = call.getString("text", "");
        boolean ok = svc.clickByText(text);
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void tapXY(PluginCall call) {
        MikaAccessibilityService svc = MikaAccessibilityService.getInstance();
        if (svc == null) {
            call.reject("Accessibility service not enabled.");
            return;
        }
        float x = call.getFloat("x", 0f);
        float y = call.getFloat("y", 0f);
        boolean ok = svc.tapXY(x, y);
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void swipe(PluginCall call) {
        MikaAccessibilityService svc = MikaAccessibilityService.getInstance();
        if (svc == null) {
            call.reject("Accessibility service not enabled.");
            return;
        }
        String direction = call.getString("direction", "down");
        boolean ok = svc.swipeDirection(direction);
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void typeText(PluginCall call) {
        MikaAccessibilityService svc = MikaAccessibilityService.getInstance();
        if (svc == null) {
            call.reject("Accessibility service not enabled.");
            return;
        }
        String text = call.getString("text", "");
        boolean ok = svc.typeIntoFocusedOrEditable(text);
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void globalAction(PluginCall call) {
        MikaAccessibilityService svc = MikaAccessibilityService.getInstance();
        if (svc == null) {
            call.reject("Accessibility service not enabled.");
            return;
        }
        String action = call.getString("action", "home");
        boolean ok = svc.runGlobalAction(action);
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }
}
