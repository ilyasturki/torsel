package io.github.ilyasturki.torsel;

import android.view.HapticFeedbackConstants;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "Touch")
public class TouchPlugin extends Plugin {

    // The view's haptics, unlike the vibrator service, obey the system's touch-feedback setting.
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void tick(PluginCall call) {
        getActivity().runOnUiThread(() -> getBridge().getWebView().performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK));
    }
}
