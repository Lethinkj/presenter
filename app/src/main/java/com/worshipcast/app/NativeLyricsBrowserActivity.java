package com.worshipcast.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

public class NativeLyricsBrowserActivity extends Activity {
    public static final String EXTRA_INITIAL_URL = "initialUrl";
    public static final String EXTRA_RESULT_TITLE = "resultTitle";
    public static final String EXTRA_RESULT_URL = "resultUrl";
    public static final String EXTRA_RESULT_STANZAS_JSON = "resultStanzasJson";

    private WebView webView;
    private EditText urlInput;
    private ProgressBar progressBar;
    private Button backBtn;
    private Button forwardBtn;
    private Button importBtn;
    private TextView importMessage;

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        );
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#090a0b"));
        root.setFitsSystemWindows(true);

        // Top toolbar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.parseColor("#151618"));
        topBar.setPadding(dp(8), dp(8), dp(8), dp(8));

        Button closeBtn = makeIconButton("✕", Color.parseColor("#2A2A2A"), Color.WHITE);
        closeBtn.setOnClickListener(v -> {
            setResult(RESULT_CANCELED);
            finish();
        });

        backBtn = makeIconButton("←", Color.parseColor("#2A2A2A"), Color.WHITE);
        backBtn.setOnClickListener(v -> {
            if (webView.canGoBack()) webView.goBack();
        });

        forwardBtn = makeIconButton("→", Color.parseColor("#2A2A2A"), Color.WHITE);
        forwardBtn.setOnClickListener(v -> {
            if (webView.canGoForward()) webView.goForward();
        });

        urlInput = new EditText(this);
        urlInput.setSingleLine(true);
        urlInput.setImeOptions(EditorInfo.IME_ACTION_GO);
        urlInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        urlInput.setHint("Search Christian songs or URL...");
        urlInput.setHintTextColor(Color.parseColor("#888888"));
        urlInput.setTextColor(Color.WHITE);
        urlInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        urlInput.setPadding(dp(10), dp(8), dp(10), dp(8));

        GradientDrawable inputBg = new GradientDrawable();
        inputBg.setColor(Color.parseColor("#202124"));
        inputBg.setCornerRadius(dp(8));
        inputBg.setStroke(dp(1), Color.parseColor("#383838"));
        urlInput.setBackground(inputBg);

        LinearLayout.LayoutParams inputLp = new LinearLayout.LayoutParams(0, dp(38), 1f);
        inputLp.setMargins(dp(6), 0, dp(6), 0);
        urlInput.setLayoutParams(inputLp);

        urlInput.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO ||
                (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN)) {
                navigateFromInput(urlInput.getText().toString());
                hideKeyboard();
                return true;
            }
            return false;
        });

        Button goBtn = makeIconButton("Go", Color.parseColor("#332914"), Color.parseColor("#FFC647"));
        goBtn.setOnClickListener(v -> {
            navigateFromInput(urlInput.getText().toString());
            hideKeyboard();
        });

        topBar.addView(closeBtn);
        topBar.addView(backBtn);
        topBar.addView(forwardBtn);
        topBar.addView(urlInput);
        topBar.addView(goBtn);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setVisibility(View.GONE);
        LinearLayout.LayoutParams progLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(3)
        );
        progressBar.setLayoutParams(progLp);

        webView = new WebView(this);
        LinearLayout.LayoutParams webLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        );
        webView.setLayoutParams(webLp);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress < 100) {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                } else {
                    progressBar.setVisibility(View.GONE);
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    return false;
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                if (url != null && !urlInput.hasFocus()) {
                    urlInput.setText(url);
                }
                updateNavButtons();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null && !urlInput.hasFocus()) {
                    urlInput.setText(url);
                }
                updateNavButtons();
            }
        });

        // Bottom action bar with Import Lyrics
        LinearLayout bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.HORIZONTAL);
        bottomBar.setGravity(Gravity.CENTER);
        bottomBar.setBackgroundColor(Color.parseColor("#151618"));
        bottomBar.setPadding(dp(12), dp(8), dp(12), dp(10));

        importBtn = new Button(this);
        importBtn.setText("Extract & Import Lyrics from This Page");
        importBtn.setAllCaps(false);
        importBtn.setTypeface(null, Typeface.BOLD);
        importBtn.setTextColor(Color.parseColor("#111111"));
        importBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        GradientDrawable importBg = new GradientDrawable();
        importBg.setColor(Color.parseColor("#FFC647"));
        importBg.setCornerRadius(dp(10));
        importBtn.setBackground(importBg);
        importBtn.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(42)
        ));
        importBtn.setOnClickListener(v -> extractLyricsFromWebView());

        bottomBar.addView(importBtn);

        importMessage = new TextView(this);
        importMessage.setBackgroundColor(Color.parseColor("#202124"));
        importMessage.setTextColor(Color.parseColor("#F4D35E"));
        importMessage.setPadding(dp(16), dp(12), dp(16), dp(12));
        importMessage.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        importMessage.setVisibility(View.GONE);
        importMessage.setOnClickListener(v -> v.setVisibility(View.GONE));

        root.addView(topBar);
        root.addView(progressBar);
        root.addView(webView);
        root.addView(importMessage);
        root.addView(bottomBar);
        setContentView(root);

        String initialUrl = getIntent().getStringExtra(EXTRA_INITIAL_URL);
        if (initialUrl == null || initialUrl.trim().isEmpty()) {
            initialUrl = "https://www.google.com/search?q=tamil+christian+song+lyrics";
        }
        urlInput.setText(initialUrl);
        webView.loadUrl(initialUrl);
    }

    private final Runnable hideMessage = () -> importMessage.setVisibility(View.GONE);

    private void showImportMessage(String text) {
        importMessage.removeCallbacks(hideMessage);
        importMessage.setText(text);
        importMessage.setVisibility(View.VISIBLE);
        importMessage.postDelayed(hideMessage, 5000);
    }

    private Button makeIconButton(String label, int bgColor, int textColor) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextColor(textColor);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        btn.setPadding(dp(4), 0, dp(4), 0);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(bgColor);
        bg.setCornerRadius(dp(8));
        btn.setBackground(bg);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(36), dp(38));
        lp.setMargins(dp(2), 0, dp(2), 0);
        btn.setLayoutParams(lp);
        return btn;
    }

    private void updateNavButtons() {
        backBtn.setAlpha(webView.canGoBack() ? 1f : 0.4f);
        forwardBtn.setAlpha(webView.canGoForward() ? 1f : 0.4f);
    }

    private void hideKeyboard() {
        InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (imm != null && urlInput != null) {
            imm.hideSoftInputFromWindow(urlInput.getWindowToken(), 0);
        }
    }

    private void navigateFromInput(String raw) {
        String trimmed = raw == null ? "" : raw.trim();
        if (trimmed.isEmpty()) return;

        String target;
        if (trimmed.matches("(?i)^https?://.*")) {
            target = trimmed;
        } else if (trimmed.matches("(?i)^[a-z0-9][\\w.-]*\\.[a-z]{2,}(/.*|$)")) {
            target = "https://" + trimmed;
        } else {
            String query = trimmed.toLowerCase().contains("christian")
                ? trimmed
                : trimmed + " christian song lyrics";
            target = "https://www.google.com/search?q=" + Uri.encode(query);
        }
        webView.loadUrl(target);
    }

    private void extractLyricsFromWebView() {
        importBtn.setEnabled(false);
        importBtn.setText("Extracting lyrics...");

        String js = "(function(){" +
            "try {" +
            "  var url = window.location.href || '';" +
            "  var h1 = document.querySelector('h1, .entry-title, .post-title');" +
            "  var title = (h1 ? h1.innerText : document.title || '').replace(/Lyrics Song Chords PPT.*/i,'').replace(/Song Lyrics Chords PPT.*/i,'').replace(/Lyrics PPT Chords.*/i,'').replace(/\\s+-\\s+.*/,'').replace(/\\s+/g,' ').trim();" +
            "  var stanzas = [];" +
            "  var pushBlock = function(text) {" +
            "    if (!text) return;" +
            "    var parts = String(text).replace(/\\r/g,'\\n').split(/\\n\\s*\\n+/);" +
            "    for (var i = 0; i < parts.length; i++) {" +
            "      var s = parts[i].trim();" +
            "      if (s.length > 8 && !/cookie|comment|subscribe|share|menu|privacy|terms|posted on|posted in|breadcrumb|related posts|all rights reserved|copyright/i.test(s) && stanzas.indexOf(s) === -1) {" +
            "        stanzas.push(s);" +
            "      }" +
            "    }" +
            "  };" +
            "  var tamilPs = document.querySelectorAll('#tamiltext p');" +
            "  if (tamilPs && tamilPs.length > 0) {" +
            "    tamilPs.forEach(function(p){ pushBlock(p.innerText); });" +
            "  }" +
            "  if (stanzas.length === 0) {" +
            "    var container = document.querySelector('.entry-content, .post-content, .td-post-content, article, main') || document.body;" +
            "    var ps = container ? container.querySelectorAll('p, pre, .lyrics, .lyric') : [];" +
            "    ps.forEach(function(p){ pushBlock(p.innerText); });" +
            "    if (stanzas.length === 0 && container) {" +
            "      pushBlock(container.innerText);" +
            "    }" +
            "  }" +
            "  return JSON.stringify({ title: title, url: url, stanzas: stanzas.slice(0, 80) });" +
            "} catch (e) { return JSON.stringify({ error: String(e) }); }" +
            "})();";

        webView.evaluateJavascript(js, value -> {
            importBtn.setEnabled(true);
            importBtn.setText("Extract & Import Lyrics from This Page");
            try {
                String unescaped = value;
                if (unescaped != null && unescaped.startsWith("\"") && unescaped.endsWith("\"")) {
                    unescaped = new JSONArray("[" + unescaped + "]").getString(0);
                }
                JSONObject obj = new JSONObject(unescaped == null ? "{}" : unescaped);
                JSONArray stanzas = obj.optJSONArray("stanzas");
                if (stanzas == null || stanzas.length() == 0) {
                    showImportMessage("Open a page with song lyrics, then tap Import.");
                    return;
                }
                Intent result = new Intent();
                result.putExtra(EXTRA_RESULT_TITLE, obj.optString("title", ""));
                result.putExtra(EXTRA_RESULT_URL, obj.optString("url", webView.getUrl()));
                result.putExtra(EXTRA_RESULT_STANZAS_JSON, stanzas.toString());
                setResult(RESULT_OK, result);
                finish();
            } catch (Exception ex) {
                showImportMessage("Could not read the lyrics. Try another page.");
            }
        });
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            setResult(RESULT_CANCELED);
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (importMessage != null) importMessage.removeCallbacks(hideMessage);
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
