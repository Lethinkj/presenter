package com.worshipcast.app;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.ModelDownloadListener;
import android.speech.RecognitionListener;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.List;
import java.util.Locale;

@CapacitorPlugin(name = "TamilVoice", permissions = {
    @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO })
})
public class TamilVoicePlugin extends Plugin {
    private static final String LANGUAGE = "ta-IN";
    private static final String UNSUPPORTED = "This phone’s offline recognizer doesn’t support Tamil. Type in Tamil or Tanglish.";
    private static final String PENDING = "Android is preparing offline Tamil. Try the mic again after installation.";
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private PluginCall pending;
    private final Runnable timeout = () -> fail("Voice service timed out. Try again.", "TIMEOUT");

    @PluginMethod
    public void available(PluginCall call) {
        boolean offline = Build.VERSION.SDK_INT >= 31
            && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
        boolean system = SpeechRecognizer.isRecognitionAvailable(getContext());
        call.resolve(new JSObject().put("offline", offline).put("system", system));
    }

    @PluginMethod
    public void checkPack(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33) {
            call.resolve();
            return;
        }
        main.post(() -> begin(call, "check"));
    }

    @PluginMethod
    public void listen(PluginCall call) {
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            requestPermissionForAlias("mic", call, "microphoneGranted");
        } else {
            microphoneGranted(call);
        }
    }

    @PermissionCallback
    private void microphoneGranted(PluginCall call) {
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            call.reject("Allow microphone access in Android settings to search by voice.");
            return;
        }
        main.post(() -> begin(call, call.getBoolean("system", false) ? "system" : "offline"));
    }

    @PluginMethod
    public void install(PluginCall call) {
        main.post(() -> begin(call, "install"));
    }

    private void begin(PluginCall call, String mode) {
        boolean system = mode.equals("system");
        boolean install = mode.equals("install");
        if (pending != null) {
            call.reject("Voice search is busy.", "BUSY");
            return;
        }
        if (!system && Build.VERSION.SDK_INT < 31) {
            call.reject(UNSUPPORTED, "UNSUPPORTED");
            return;
        }
        pending = call;
        main.postDelayed(timeout, install ? 90000 : mode.equals("check") ? 5000 : 25000);
        try {
            // Only the explicit system mode may use the network-backed recognizer.
            recognizer = system ? SpeechRecognizer.createSpeechRecognizer(getContext())
                : SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, LANGUAGE)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, !system);
            if (system) {
                startRecognition(call, intent, true);
            } else if (install && Build.VERSION.SDK_INT >= 33) {
                download(call, intent);
            } else if (Build.VERSION.SDK_INT >= 33) {
                checkTamil(call, intent, mode.equals("check"));
            } else {
                startRecognition(call, intent, false);
            }
        } catch (RuntimeException error) {
            fail("Android speech service unavailable.", "UNAVAILABLE");
        }
    }

    private static String tamilTag(List<String> languages) {
        for (String tag : languages) {
            String normalized = tag.replace('_', '-');
            if ("ta".equals(Locale.forLanguageTag(normalized).getLanguage())) return normalized;
        }
        return null;
    }

    @android.annotation.TargetApi(33)
    private void checkTamil(PluginCall call, Intent intent, boolean checkOnly) {
        recognizer.checkRecognitionSupport(intent, main::post, new RecognitionSupportCallback() {
            public void onSupportResult(RecognitionSupport support) {
                if (pending != call) return;
                String installed = tamilTag(support.getInstalledOnDeviceLanguages());
                if (checkOnly) {
                    if (installed != null) complete("installed");
                    else if (tamilTag(support.getPendingOnDeviceLanguages()) != null) complete("pending");
                    else if (tamilTag(support.getSupportedOnDeviceLanguages()) != null) complete("download");
                    else if (!support.getSupportedOnDeviceLanguages().isEmpty()) complete("unsupported");
                    else complete("unknown");
                    return;
                }
                if (installed != null) {
                    startRecognition(call, intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, installed), false);
                } else if (tamilTag(support.getPendingOnDeviceLanguages()) != null) {
                    fail(PENDING, "PENDING");
                } else if (tamilTag(support.getSupportedOnDeviceLanguages()) != null) {
                    missingModel();
                } else {
                    // Some services omit language lists. Let the offline engine decide.
                    startRecognition(call, intent, false);
                }
            }
            public void onError(int code) {
                if (pending != call) return;
                if (checkOnly) complete("unknown");
                else startRecognition(call, intent, false);
            }
        });
    }

    @android.annotation.TargetApi(33)
    private void download(PluginCall call, Intent intent) {
        // Model installation is only requested by an explicit button tap. No recording.
        if (Build.VERSION.SDK_INT < 34) {
            recognizer.triggerModelDownload(intent);
            completeDownload("pending", "Tamil pack requested. Try the mic after Android finishes installing it.");
            return;
        }
        recognizer.triggerModelDownload(intent, main::post, new ModelDownloadListener() {
            public void onProgress(int percent) {
                if (pending != call) return;
                main.removeCallbacks(timeout);
                main.postDelayed(timeout, 90000);
                notifyListeners("packProgress", new JSObject().put("percent", percent));
            }
            public void onScheduled() { if (pending == call) completeDownload("pending", PENDING); }
            public void onSuccess() { if (pending == call) completeDownload("installed", "Offline Tamil is ready. Tap the mic to search."); }
            public void onError(int code) {
                if (pending != call) return;
                if (code == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED) fail(UNSUPPORTED, "UNSUPPORTED");
                else fail("Android couldn’t confirm the Tamil installation. Check offline speech settings (" + code + ").", "INSTALL_FAILED");
            }
        });
    }

    private void missingModel() {
        if (Build.VERSION.SDK_INT >= 33) {
            fail("Tamil isn’t installed. Download the language pack once? Speech stays on this phone.", "MODEL_MISSING");
        } else {
            fail("Install Tamil in Android’s offline speech settings, then try again.", "SETTINGS");
        }
    }

    private void startRecognition(PluginCall call, Intent intent, boolean system) {
        recognizer.setRecognitionListener(new RecognitionListener() {
            public void onResults(Bundle data) {
                if (pending != call) return;
                List<String> matches = data.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches != null) {
                    for (String text : matches) {
                        if (text.matches(".*[஀-௿].*")) {
                            complete(text);
                            return;
                        }
                    }
                }
                fail("Try saying the song title in Tamil again.", "NO_MATCH");
            }
            public void onError(int code) {
                if (pending != call) return;
                if (system && (code == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ||
                    code == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE)) {
                    fail("The Android speech service can’t recognize Tamil. Check your speech service settings.", "SYSTEM_LANGUAGE");
                    return;
                }
                switch (code) {
                    case SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                        fail("Speech service couldn’t connect. Check your connection.", "NETWORK");
                    case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED -> fail(UNSUPPORTED, "UNSUPPORTED");
                    case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> missingModel();
                    case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> fail("Allow microphone access in Android settings.", "PERMISSION");
                    case SpeechRecognizer.ERROR_AUDIO -> fail("Couldn’t record. Check your microphone and Android mic access.", "AUDIO");
                    case SpeechRecognizer.ERROR_RECOGNIZER_BUSY, SpeechRecognizer.ERROR_TOO_MANY_REQUESTS ->
                        fail("Speech recognition is busy. Wait a moment and retry.", "BUSY");
                    case SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                        fail("No Tamil speech detected. Try saying the title again.", "NO_MATCH");
                    default -> fail("Android speech service error " + code + ". Try again or type the song title.", "SERVICE");
                }
            }
            public void onReadyForSpeech(Bundle data) {}
            public void onBeginningOfSpeech() {}
            public void onRmsChanged(float level) {}
            public void onBufferReceived(byte[] buffer) {}
            public void onEndOfSpeech() {}
            public void onPartialResults(Bundle data) {}
            public void onEvent(int event, Bundle data) {}
        });
        try {
            recognizer.startListening(intent);
        } catch (RuntimeException error) {
            fail("Couldn’t start speech recognition.", "SERVICE");
        }
    }

    private PluginCall release() {
        PluginCall call = pending;
        pending = null;
        main.removeCallbacks(timeout);
        if (recognizer != null) recognizer.destroy();
        recognizer = null;
        return call;
    }

    private void completeDownload(String status, String text) {
        PluginCall call = release();
        if (call != null) call.resolve(new JSObject().put("text", text).put("status", status));
    }

    private void complete(String text) {
        PluginCall call = release();
        if (call != null) call.resolve(new JSObject().put("text", text));
    }

    private void fail(String message, String code) {
        PluginCall call = release();
        if (call != null) call.reject(message, code);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        main.post(() -> {
            complete("");
            call.resolve();
        });
    }

    @Override protected void handleOnStop() {
        if (pending != null && "install".equals(pending.getMethodName())) return;
        complete("");
    }
    @Override protected void handleOnDestroy() { complete(""); }
}
