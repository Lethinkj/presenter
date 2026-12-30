package com.worshipcast.app;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

@CapacitorPlugin(name = "ImageShare")
public class ImageSharePlugin extends Plugin {
    @PluginMethod
    public void share(PluginCall call) {
        String type = call.getString("type", "");
        String suffix = switch (type) {
            case "image/jpeg" -> ".jpg";
            case "image/png" -> ".png";
            case "image/webp" -> ".webp";
            default -> null;
        };
        if (suffix == null) {
            call.reject("Unsupported image format.");
            return;
        }
        try {
            File dir = new File(getContext().getCacheDir(), "shared-images");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cache unavailable");
            // Recipients can read asynchronously after the chooser closes.
            File[] expired = dir.listFiles(file -> file.lastModified() < System.currentTimeMillis() - 86400000L);
            if (expired != null) for (File file : expired) file.delete();
            byte[] bytes = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            if (bytes.length == 0) throw new IOException("Empty image");
            File file = File.createTempFile("WorshipCast-", suffix, dir);
            try (FileOutputStream output = new FileOutputStream(file)) {
                output.write(bytes);
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType(type)
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newUri(getContext().getContentResolver(), "WorshipCast image", uri));
            getActivity().runOnUiThread(() -> {
                try {
                    getActivity().startActivity(Intent.createChooser(send, "Share image"));
                    call.resolve();
                } catch (RuntimeException error) {
                    call.reject("Could not open Android sharing.", error);
                }
            });
        } catch (IOException | RuntimeException error) {
            call.reject("Could not prepare the image for sharing.", error);
        }
    }
}
