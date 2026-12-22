package id.spotrace.companion;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SpotMonitorPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
