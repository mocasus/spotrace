package id.spotrace.companion;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SpotMonitorPlugin.class);
        super.onCreate(savedInstanceState);
        handleOledIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOledIntent(intent);
    }

    private void handleOledIntent(Intent intent) {
        if (intent != null && intent.getBooleanExtra("open_oled", false)) {
            intent.removeExtra("open_oled");
            SpotStateHolder.pendingOledLaunch = true;
            SpotStateHolder.notifyListeners(this);
        }
    }
}
