package com.projectmika.companion;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MikaScreenControlPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
