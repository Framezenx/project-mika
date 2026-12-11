package com.projectmika.companion;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.os.Build;
import android.os.Bundle;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.ArrayList;
import java.util.List;

/**
 * Native Android AccessibilityService allowing MIKA to read visible screen labels,
 * tap UI elements, scroll/swipe, type text, and perform global navigation actions
 * ONLY after the user explicitly enables MIKA in Android Accessibility Settings.
 */
public class MikaAccessibilityService extends AccessibilityService {
    private static volatile MikaAccessibilityService instance;

    public static MikaAccessibilityService getInstance() {
        return instance;
    }

    public static boolean isConnected() {
        return instance != null;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // On-demand screen inspection is triggered by MikaScreenControlPlugin.
    }

    @Override
    public void onInterrupt() {
        // Required override.
    }

    @Override
    public void onDestroy() {
        instance = null;
        super.onDestroy();
    }

    public String getVisibleScreenSummary() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) {
            return "No active window detected.";
        }
        List<String> items = new ArrayList<>();
        collectVisibleText(root, items, 40);
        if (items.isEmpty()) {
            return "Screen is visible but no readable text nodes were found.";
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < items.size(); i++) {
            if (i > 0) sb.append(" | ");
            sb.append(items.get(i));
        }
        return sb.toString();
    }

    private void collectVisibleText(AccessibilityNodeInfo node, List<String> out, int limit) {
        if (node == null || out.size() >= limit) return;
        CharSequence text = node.getText();
        CharSequence desc = node.getContentDescription();
        if (text != null && text.toString().trim().length() > 0) {
            out.add(text.toString().trim());
        } else if (desc != null && desc.toString().trim().length() > 0) {
            out.add(desc.toString().trim());
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            collectVisibleText(node.getChild(i), out, limit);
        }
    }

    public boolean clickByText(String query) {
        if (query == null || query.trim().isEmpty()) return false;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        String needle = query.trim().toLowerCase();
        AccessibilityNodeInfo target = findNodeByText(root, needle);
        if (target == null) return false;

        AccessibilityNodeInfo clickable = target;
        while (clickable != null && !clickable.isClickable()) {
            clickable = clickable.getParent();
        }
        if (clickable != null) {
            return clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        }
        return target.performAction(AccessibilityNodeInfo.ACTION_CLICK);
    }

    private AccessibilityNodeInfo findNodeByText(AccessibilityNodeInfo node, String needle) {
        if (node == null) return null;
        CharSequence text = node.getText();
        CharSequence desc = node.getContentDescription();
        if (text != null && text.toString().toLowerCase().contains(needle)) return node;
        if (desc != null && desc.toString().toLowerCase().contains(needle)) return node;
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo found = findNodeByText(node.getChild(i), needle);
            if (found != null) return found;
        }
        return null;
    }

    public boolean typeIntoFocusedOrEditable(String text) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (target == null) {
            target = findFirstEditable(root);
        }
        if (target == null) return false;

        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    private AccessibilityNodeInfo findFirstEditable(AccessibilityNodeInfo node) {
        if (node == null) return null;
        if (node.isEditable()) return node;
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo found = findFirstEditable(node.getChild(i));
            if (found != null) return found;
        }
        return null;
    }

    public boolean tapXY(float x, float y) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        Path path = new Path();
        path.moveTo(x, y);
        GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, 60);
        GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();
        return dispatchGesture(gesture, null, null);
    }

    public boolean swipeDirection(String direction) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        int w = getResources().getDisplayMetrics().widthPixels;
        int h = getResources().getDisplayMetrics().heightPixels;
        float x1 = w * 0.5f, y1 = h * 0.72f, x2 = w * 0.5f, y2 = h * 0.28f;

        if ("up".equalsIgnoreCase(direction)) {
            y1 = h * 0.30f; y2 = h * 0.75f;
        } else if ("left".equalsIgnoreCase(direction)) {
            x1 = w * 0.80f; y1 = h * 0.50f; x2 = w * 0.20f; y2 = h * 0.50f;
        } else if ("right".equalsIgnoreCase(direction)) {
            x1 = w * 0.20f; y1 = h * 0.50f; x2 = w * 0.80f; y2 = h * 0.50f;
        }

        Path path = new Path();
        path.moveTo(x1, y1);
        path.lineTo(x2, y2);
        GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, 320);
        GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();
        return dispatchGesture(gesture, null, null);
    }

    public boolean runGlobalAction(String action) {
        if ("back".equalsIgnoreCase(action)) return performGlobalAction(GLOBAL_ACTION_BACK);
        if ("home".equalsIgnoreCase(action)) return performGlobalAction(GLOBAL_ACTION_HOME);
        if ("recents".equalsIgnoreCase(action)) return performGlobalAction(GLOBAL_ACTION_RECENTS);
        if ("notifications".equalsIgnoreCase(action)) return performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS);
        return false;
    }
}
