package com.worshipcast.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "OfflinePresenter")
public class OfflinePresenterPlugin extends Plugin {

    @PluginMethod
    public void setKeepAwake(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().getDecorView().setKeepScreenOn(enabled);
            call.resolve();
        });
    }

    @PluginMethod
    public void startServer(PluginCall call) {
        int port = call.getInt("port", 8901);
        String room = call.getString("room", "DEFAULT");

        try {
            OfflinePresenterServer server = OfflinePresenterServer.startServer(port, getContext().getAssets());
            String host = OfflinePresenterServer.getLocalIpv4Address();
            if (host == null) host = "";

            JSObject out = new JSObject();
            out.put("running", true);
            out.put("host", host);
            out.put("port", port);
            out.put("room", room);
            String urlHost = host.isEmpty() ? "localhost" : host;
            out.put("url", "http://" + urlHost + ":" + port + "/room/" + room.toLowerCase(java.util.Locale.ROOT));
            out.put("wsUrl", "ws://" + urlHost + ":" + port + "/ws?room=" + room);
            call.resolve(out);
        } catch (Exception ex) {
            call.reject("Failed to start offline presenter server: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void stopServer(PluginCall call) {
        OfflinePresenterServer.stopServer();
        JSObject out = new JSObject();
        out.put("running", false);
        call.resolve(out);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        boolean running = OfflinePresenterServer.isRunning();
        String host = OfflinePresenterServer.getLocalIpv4Address();
        if (host == null) host = "";

        JSObject out = new JSObject();
        out.put("running", running);
        OfflinePresenterServer server = OfflinePresenterServer.getInstance();
        if (server != null) out.put("port", server.getListeningPort());
        out.put("host", host);
        call.resolve(out);
    }

    @PluginMethod
    public void present(PluginCall call) {
        OfflinePresenterServer server = OfflinePresenterServer.getInstance();
        if (server == null) {
            call.reject("Offline presenter server is not running");
            return;
        }

        String room = call.getString("room", "DEFAULT");
        String text = call.getString("text", "");
        String font = call.getString("font", "");
        String imageData = call.getString("imageData", "");
        String imageName = call.getString("imageName", "");
        int imageX = call.getInt("imageX", 0);
        int imageY = call.getInt("imageY", 0);
        String imageSize = "auto";
        String fontSize = "auto";
        try {
            Object rawFontSize = call.getData().opt("fontSize");
            if (rawFontSize != null) {
                fontSize = String.valueOf(rawFontSize);
            }
        } catch (Exception ignored) {
            fontSize = call.getString("fontSize", "auto");
        }
        try {
            Object rawImageSize = call.getData().opt("imageSize");
            if (rawImageSize != null) {
                imageSize = String.valueOf(rawImageSize);
            }
        } catch (Exception ignored) {
            imageSize = call.getString("imageSize", "auto");
        }
        String name = call.getString("name", "Anonymous");
        String deviceCode = call.getString("deviceCode", "Unknown");

        int fontWeight = call.getInt("fontWeight", 700);
        server.broadcastPresent(room, text, font, fontWeight, fontSize, imageData, imageName, imageSize, imageX, imageY, name, deviceCode);

        JSObject out = new JSObject();
        out.put("ok", true);
        call.resolve(out);
    }

    @PluginMethod
    public void clear(PluginCall call) {
        OfflinePresenterServer server = OfflinePresenterServer.getInstance();
        if (server == null) {
            call.reject("Offline presenter server is not running");
            return;
        }

        String room = call.getString("room", "DEFAULT");
        String name = call.getString("name", "Anonymous");
        String deviceCode = call.getString("deviceCode", "Unknown");

        server.broadcastClear(room, name, deviceCode);

        JSObject out = new JSObject();
        out.put("ok", true);
        call.resolve(out);
    }
}
