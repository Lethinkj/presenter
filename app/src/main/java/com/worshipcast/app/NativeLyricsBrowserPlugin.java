package com.worshipcast.app;

import android.app.Activity;
import android.content.Intent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

@CapacitorPlugin(name = "NativeLyricsBrowser")
public class NativeLyricsBrowserPlugin extends Plugin {

    @PluginMethod
    public void open(PluginCall call) {
        String initialUrl = call.getString("url", "https://www.google.com/search?q=tamil+christian+song+lyrics");
        Intent intent = new Intent(getContext(), NativeLyricsBrowserActivity.class);
        intent.putExtra(NativeLyricsBrowserActivity.EXTRA_INITIAL_URL, initialUrl);
        startActivityForResult(call, intent, "onBrowserResult");
    }

    @ActivityCallback
    private void onBrowserResult(PluginCall call, ActivityResult result) {
        if (call == null) return;

        JSObject out = new JSObject();
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            Intent data = result.getData();
            String title = data.getStringExtra(NativeLyricsBrowserActivity.EXTRA_RESULT_TITLE);
            String url = data.getStringExtra(NativeLyricsBrowserActivity.EXTRA_RESULT_URL);
            String stanzasJson = data.getStringExtra(NativeLyricsBrowserActivity.EXTRA_RESULT_STANZAS_JSON);

            out.put("imported", true);
            out.put("title", title != null ? title : "");
            out.put("url", url != null ? url : "");
            try {
                out.put("stanzas", new JSArray(stanzasJson != null ? stanzasJson : "[]"));
            } catch (Exception e) {
                out.put("stanzas", new JSArray());
            }
        } else {
            out.put("imported", false);
        }
        call.resolve(out);
    }
}
