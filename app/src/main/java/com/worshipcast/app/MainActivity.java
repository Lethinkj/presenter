package com.worshipcast.app;

import android.os.Bundle;
import android.os.SystemClock;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.WebViewListener;
import android.util.Log;
import android.webkit.WebView;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.Collections;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
	private boolean firstFrameReady;
	private static final String TAG = "WorshipCast";

	@Override
	protected void load() {
		// Earlier APKs registered the browser PWA worker on localhost. Retire it
		// before the old controller can run, without clearing songs or profiles.
		WebView view = findViewById(com.getcapacitor.android.R.id.webview);
		if (view != null && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
			WebViewCompat.addDocumentStartJavaScript(view, """
				(() => {
					const worker = navigator.serviceWorker;
					if (window !== top || !worker?.controller || sessionStorage.workerRetired) return;
					sessionStorage.workerRetired = '1';
					window.stop();
					const retry = setTimeout(() => location.reload(), 3000);
					worker.getRegistration().then(reg => reg?.unregister()).finally(() => {
						clearTimeout(retry);
						location.reload();
					});
				})();
				""", Collections.singleton("http://localhost"));
		}
		super.load();
	}

	@Override
	public void onCreate(Bundle savedInstanceState) {
		SplashScreen splash = SplashScreen.installSplashScreen(this);
		// Keep the mark visible through WebView startup, with a bounded fallback.
		long deadline = SystemClock.uptimeMillis() + 2500;
		splash.setKeepOnScreenCondition(() -> !firstFrameReady && SystemClock.uptimeMillis() < deadline);
		bridgeBuilder.addWebViewListener(new WebViewListener() {
			@Override
			public void onPageCommitVisible(WebView view, String url) {
				firstFrameReady = true;
			}
		});
		try {
			registerPlugin(OfflinePresenterPlugin.class);
		} catch (Throwable t) {
			// Keep app booting even if custom plugin initialization fails on some devices.
			Log.e(TAG, "OfflinePresenter plugin registration failed", t);
		}
		try {
			registerPlugin(NativeLyricsBrowserPlugin.class);
		} catch (Throwable t) {
			Log.e(TAG, "NativeLyricsBrowser plugin registration failed", t);
		}

		registerPlugin(TamilVoicePlugin.class);
		registerPlugin(ImageSharePlugin.class);
		super.onCreate(savedInstanceState);
	}
}
