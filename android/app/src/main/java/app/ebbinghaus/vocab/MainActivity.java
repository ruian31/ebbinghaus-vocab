package app.ebbinghaus.vocab;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(ReminderSettingsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
