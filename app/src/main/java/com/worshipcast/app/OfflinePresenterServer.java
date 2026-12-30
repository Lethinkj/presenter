package com.worshipcast.app;

import fi.iki.elonen.NanoHTTPD;
import fi.iki.elonen.NanoWSD;
import fi.iki.elonen.NanoWSD.WebSocket;
import fi.iki.elonen.NanoWSD.WebSocketFrame;

import android.content.res.AssetManager;
import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.Collections;
import java.util.Enumeration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArraySet;

class OfflinePresenterServer extends NanoWSD {
    // TV clients send a heartbeat every 6 seconds, including between slides.
    private static final int TV_READ_TIMEOUT_MS = 30_000;
    private static final int DEFAULT_PORT = 8901;
    private static volatile OfflinePresenterServer instance;

    private final Map<String, CopyOnWriteArraySet<TvSocket>> roomClients = new ConcurrentHashMap<>();
    private final Map<String, String> lastRoomPayload = new ConcurrentHashMap<>();

    private final AssetManager assets;

    private OfflinePresenterServer(int port, AssetManager assets) {
        super(port);
        this.assets = assets;
    }

    static synchronized OfflinePresenterServer startServer(int port, AssetManager assets) throws IOException {
        int finalPort = port > 0 ? port : DEFAULT_PORT;
        if (isRunning() && instance.getListeningPort() == finalPort) return instance;
        OfflinePresenterServer next = new OfflinePresenterServer(finalPort, assets);
        next.start(TV_READ_TIMEOUT_MS, false);
        stopServer();
        instance = next;
        return instance;
    }

    static synchronized void stopServer() {
        if (instance != null) {
            try {
                instance.stop();
            } catch (Exception ignored) {
                // no-op
            }
            instance = null;
        }
    }

    static synchronized OfflinePresenterServer getInstance() {
        return instance;
    }

    static synchronized boolean isRunning() {
        return instance != null && instance.isAlive();
    }

    static String getLocalIpv4Address() {
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            if (interfaces == null) return "";

            String fallback = "";

            for (NetworkInterface iface : Collections.list(interfaces)) {
                try {
                    if (!iface.isUp() || iface.isLoopback() || iface.isVirtual()) continue;
                } catch (Exception ignored) {
                    continue;
                }

                String ifName = iface.getName() == null ? "" : iface.getName().toLowerCase();
                boolean preferred = ifName.contains("wlan") || ifName.contains("ap") || ifName.contains("wifi") || ifName.contains("swlan");

                Enumeration<InetAddress> addresses = iface.getInetAddresses();
                for (InetAddress addr : Collections.list(addresses)) {
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (!isValidIpv4(ip)) continue;
                        if (!isPrivateIpv4(ip)) {
                            if (fallback.isEmpty()) fallback = ip;
                            continue;
                        }
                        if (preferred) return ip;
                        if (fallback.isEmpty()) fallback = ip;
                    }
                }
            }

            return fallback;
        } catch (Exception ignored) {
            // no-op
        }
        return "";
    }

    private static boolean isValidIpv4(String ip) {
        if (ip == null || ip.isEmpty()) return false;
        String[] parts = ip.split("\\.");
        if (parts.length != 4) return false;
        for (String part : parts) {
            if (part.isEmpty()) return false;
            try {
                int n = Integer.parseInt(part);
                if (n < 0 || n > 255) return false;
            } catch (NumberFormatException ex) {
                return false;
            }
        }
        return true;
    }

    private static boolean isPrivateIpv4(String ip) {
        String[] parts = ip.split("\\.");
        if (parts.length != 4) return false;
        int p0;
        int p1;
        try {
            p0 = Integer.parseInt(parts[0]);
            p1 = Integer.parseInt(parts[1]);
        } catch (NumberFormatException ex) {
            return false;
        }

        if (p0 == 10) return true;
        if (p0 == 192 && p1 == 168) return true;
        return p0 == 172 && p1 >= 16 && p1 <= 31;
    }

    void broadcastPresent(String room, String text, String font, int fontWeight, String fontSize, String imageData, String imageName, String imageSize, int imageX, int imageY, String name, String deviceCode) {
        String targetRoom = normalizeRoom(room);
        String payload = "{" +
            "\"type\":\"present\"," +
            "\"text\":\"" + escapeJson(text) + "\"," +
            "\"font\":\"" + escapeJson(font) + "\"," +
            "\"fontWeight\":" + fontWeight + "," +
            "\"fontSize\":\"" + escapeJson(fontSize) + "\"," +
            "\"imageData\":\"" + escapeJson(imageData) + "\"," +
            "\"imageName\":\"" + escapeJson(imageName) + "\"," +
            "\"imageSize\":\"" + escapeJson(imageSize) + "\"," +
            "\"imageX\":" + imageX + "," +
            "\"imageY\":" + imageY + "," +
            "\"name\":\"" + escapeJson(name) + "\"," +
            "\"deviceCode\":\"" + escapeJson(deviceCode) + "\"" +
            "}";
        lastRoomPayload.put(targetRoom, payload);
        broadcast(targetRoom, payload);
    }

    void broadcastClear(String room, String name, String deviceCode) {
        String targetRoom = normalizeRoom(room);
        String payload = "{" +
            "\"type\":\"clear\"," +
            "\"name\":\"" + escapeJson(name) + "\"," +
            "\"deviceCode\":\"" + escapeJson(deviceCode) + "\"" +
            "}";
        lastRoomPayload.put(targetRoom, payload);
        broadcast(targetRoom, payload);
    }

    private void broadcast(String room, String payload) {
        CopyOnWriteArraySet<TvSocket> sockets = roomClients.get(room);
        if (sockets == null) return;

        for (TvSocket socket : sockets) {
            try {
                socket.send(payload);
            } catch (IOException ignored) {
                removeClient(room, socket);
            }
        }
    }

    private synchronized void addClient(String room, TvSocket socket) {
        roomClients.computeIfAbsent(room, key -> new CopyOnWriteArraySet<>()).add(socket);

        // Replay latest state to reconnecting TVs so one tap is enough even if
        // the screen socket reconnects slightly after presenter tap.
        String latest = lastRoomPayload.get(room);
        if (latest != null && !latest.isEmpty()) {
            try {
                socket.send(latest);
            } catch (IOException ignored) {
                removeClient(room, socket);
            }
        }
    }

    private synchronized void removeClient(String room, TvSocket socket) {
        CopyOnWriteArraySet<TvSocket> sockets = roomClients.get(room);
        if (sockets == null) return;
        sockets.remove(socket);
        if (sockets.isEmpty()) roomClients.remove(room);
    }

    private static String normalizeRoom(String room) {
        String value = room == null ? "" : room.trim().toUpperCase(java.util.Locale.ROOT).replaceAll("[^A-Z0-9_-]", "");
        return value.isEmpty() ? "DEFAULT" : value.substring(0, Math.min(24, value.length()));
    }

    private static String escapeJson(String value) {
        if (value == null) return "";
        return value
            .replace("\\", "\\\\")
            .replace("\"", "\\\"")
            .replace("\n", "\\n")
            .replace("\r", "")
            .replace("\t", "\\t");
    }

    @Override
    protected Response serveHttp(IHTTPSession session) {
        String uri = session.getUri();

        if ("/health".equals(uri)) {
            return NanoHTTPD.newFixedLengthResponse(Response.Status.OK, "application/json", "{\"ok\":true}");
        }

        if ("/".equals(uri) || "/tv".equals(uri) || "/tv.html".equals(uri)) {
            String room = normalizeRoom(session.getParms().get("room"));
            return tvPage(room);
        }

        if (uri != null && uri.matches("/presenter-fonts/[a-z0-9-]+[.](woff2|css)")) {
            String mime = uri.endsWith(".css") ? "text/css" : "font/woff2";
            try {
                return NanoHTTPD.newChunkedResponse(Response.Status.OK, mime, assets.open("public" + uri));
            } catch (IOException ignored) {
                return NanoHTTPD.newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "Font unavailable");
            }
        }

        if (uri != null && (uri.startsWith("/room/") || uri.startsWith("/t/"))) {
            String room = normalizeRoom(uri.substring(uri.startsWith("/room/") ? 6 : 3));
            return tvPage(room);
        }

        return NanoHTTPD.newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "Not Found");
    }

    @Override
    protected WebSocket openWebSocket(IHTTPSession handshake) {
        String room = normalizeRoom(handshake.getParms().get("room"));
        return new TvSocket(handshake, room);
    }

    private Response tvPage(String room) {
        Response response = NanoHTTPD.newFixedLengthResponse(Response.Status.OK, "text/html", renderTvPage(room));
        response.addHeader("Cache-Control", "no-store");
        return response;
    }

    private String renderTvPage(String room) {
        String safeRoom = escapeJson(room);
        return "<!doctype html>" +
            "<html><head><meta charset='utf-8'/>" +
            "<meta name='viewport' content='width=device-width, initial-scale=1'/>" +
            "<title>WorshipCast</title>" +
            "<link rel='stylesheet' href='/presenter-fonts/fonts.css'>" +
            "<style>body{margin:0;background:#000;color:#fff;font-family:Arial,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;overflow:hidden}#wrap{width:92vw;height:92vh;display:flex;align-items:center;justify-content:center;text-align:center}.line{font-size:8vw;font-weight:700;line-height:1.25;white-space:pre-wrap;max-width:100%;max-height:100%}.presented-image{flex:none;max-width:98%;max-height:98%;width:auto;height:auto;object-fit:contain;border-radius:10px}.meta{position:fixed;bottom:16px;right:16px;color:#6f6f6f;font-size:14px}</style>" +
            "</head><body><div id='wrap'><div class='line' id='line'>Waiting for presentation...</div><div class='meta'>Room: " + safeRoom + "</div></div>" +
            "<script>" +
            "const ROOM='" + safeRoom + "';" +
            "const wrap=document.getElementById('wrap');" +
            "const line=document.getElementById('line');" +
            "let currentMode='auto';" +
            "let imageEl=null;" +
            "function autoFit(){if(currentMode!=='auto') return;const txt=(line.textContent||'').trim();if(!txt){line.style.fontSize='8vw';return;}const maxW=wrap.clientWidth;const maxH=wrap.clientHeight*0.98;let low=16;let high=Math.max(30,Math.floor(window.innerWidth*0.22));let best=low;while(low<=high){const mid=Math.floor((low+high)/2);line.style.fontSize=mid+'px';line.style.lineHeight='1.25';const fits=(line.scrollWidth<=maxW&&line.scrollHeight<=maxH);if(fits){best=mid;low=mid+1;}else{high=mid-1;}}line.style.fontSize=best+'px';}" +
            "function applyFontSetting(raw){const val=(raw===undefined||raw===null)?'auto':String(raw).trim().toLowerCase();if(!val||val==='auto'){currentMode='auto';autoFit();return;}const n=parseFloat(val);if(!Number.isNaN(n)&&n>0){currentMode='manual';line.style.fontSize=n+'vw';}else{currentMode='auto';autoFit();}}" +
            "function applyImageSize(raw){if(!imageEl) return;const val=(raw===undefined||raw===null)?'auto':String(raw).trim().toLowerCase();if(!val||val==='auto'){imageEl.style.width='auto';imageEl.style.height='auto';imageEl.style.maxWidth='98%';imageEl.style.maxHeight='98%';return;}const n=parseFloat(val);if(!Number.isNaN(n)&&n>0){const clamped=Math.max(10,Math.min(200,n));imageEl.style.width=clamped+'%';imageEl.style.height='auto';imageEl.style.maxWidth='none';imageEl.style.maxHeight='none';}else{applyImageSize('auto');}}" +
            """
            let activeSocket, reconnectTimer, lastReply;
            function connect(){
                clearTimeout(reconnectTimer);
                const proto=location.protocol==='https:'?'wss':'ws';
                const ws=new WebSocket(proto+'://'+location.host+'/ws?room='+encodeURIComponent(ROOM));
                activeSocket=ws;
                lastReply=Date.now();
                ws.onopen=()=>{ if(ws===activeSocket) heartbeat(); };
                ws.onclose=()=>{ if(ws===activeSocket) reconnect(); };
                ws.onerror=ws.onclose;
                ws.onmessage=(e)=>{
                    if(ws!==activeSocket) return;
                    lastReply=Date.now();
                    if(e.data==='pong') return;
                    try{const d=JSON.parse(e.data||'{}');
            """ +
            "if(d.type==='present'){if(d.imageData){if(!imageEl){imageEl=document.createElement('img');imageEl.className='presented-image';imageEl.alt='Presented image';wrap.innerHTML='';wrap.appendChild(imageEl);}if(imageEl.src!==d.imageData)imageEl.src=d.imageData;applyImageSize(d.imageSize);imageEl.style.transform='translate('+(Number(d.imageX)||0)+'%,'+(Number(d.imageY)||0)+'%)';return;}if(imageEl){wrap.innerHTML='';wrap.appendChild(line);imageEl=null;}if(d.font){line.style.fontFamily=d.font;}line.style.fontWeight=d.fontWeight||700;line.textContent=d.text||'';applyFontSetting(d.fontSize);requestAnimationFrame(autoFit);}if(d.type==='clear'){line.textContent='';if(imageEl){wrap.innerHTML='';wrap.appendChild(line);imageEl=null;}}}catch(_){}};" +
            """
            }
            function reconnect(){
                const old=activeSocket;
                activeSocket=null;
                if(old) old.close();
                clearTimeout(reconnectTimer);
                reconnectTimer=setTimeout(connect,1000);
            }
            function heartbeat(){
                const ws=activeSocket;
                if(!ws) return;
                if(Date.now()-lastReply>15000) return reconnect();
                if(ws.readyState===WebSocket.OPEN) ws.send('ping');
            }
            setInterval(heartbeat,6000);
            window.addEventListener('online',heartbeat);
            document.addEventListener('visibilitychange',()=>{if(!document.hidden) heartbeat();});
            """ +
            "window.addEventListener('resize',()=>{if(currentMode==='auto'){autoFit();}});" +
            "if(document.fonts&&document.fonts.addEventListener)document.fonts.addEventListener('loadingdone',autoFit);" +
            "connect();" +
            "</script></body></html>";
    }

    private final class TvSocket extends WebSocket {
        private final String room;

        TvSocket(IHTTPSession handshakeRequest, String room) {
            super(handshakeRequest);
            this.room = room;
        }

        @Override
        protected void onOpen() {
            addClient(room, this);
        }

        @Override
        protected void onClose(WebSocketFrame.CloseCode code, String reason, boolean initiatedByRemote) {
            removeClient(room, this);
        }

        @Override
        protected void onMessage(WebSocketFrame message) {
            if ("ping".equals(message.getTextPayload())) {
                try {
                    send("pong");
                } catch (IOException ignored) {
                    removeClient(room, this);
                }
            }
        }

        @Override
        protected void onPong(WebSocketFrame pong) {
            // no-op
        }

        @Override
        protected void onException(IOException exception) {
            removeClient(room, this);
        }
    }
}
