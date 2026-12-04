package app.lessn.timetable;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * Keeps one live connection to the Lessn server so messages and calls arrive at once, also with the app closed
 * (Android needs a small permanent notification for that; its channel can be hidden in the system settings).
 */
public class ChatService extends Service {
    private volatile boolean running = false;
    private volatile HttpURLConnection con;
    private Thread worker;

    static void start(Context c) {
        if (!Chat.instant(c)) { stop(c); return; }
        try { ContextCompat.startForegroundService(c, new Intent(c, ChatService.class)); } catch (Exception ignored) { /* not allowed right now (background start); ChatWorker covers it */ }
    }
    static void stop(Context c) { c.stopService(new Intent(c, ChatService.class)); }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Chat.ensureChannels(this);
        Notification n = new NotificationCompat.Builder(this, Chat.CH_LIVE)
            .setSmallIcon(R.drawable.ic_stat_lessn)
            .setContentTitle(Chat.label(this, "liveTitle", "Lessn chats are connected"))
            .setContentText(Chat.label(this, "liveText", "So messages arrive at once. Tap to hide this notice."))
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setOngoing(true).setShowWhen(false)
            .setContentIntent(Notifs.openApp(this, "chat-settings"))
            .build();
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(48888, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
            else startForeground(48888, n);
        } catch (Exception e) { stopSelf(); return START_NOT_STICKY; }
        if (!Chat.instant(this)) { stopSelf(); return START_NOT_STICKY; }
        if (!running) {
            running = true;
            worker = new Thread(this::loop, "lessn-chat");
            worker.start();
        }
        return START_STICKY;
    }

    private void loop() {
        long wait = 2000;
        while (running && Chat.instant(this)) {
            long started = System.currentTimeMillis();
            try {
                String q = "/api/events?bg=1&t=" + URLEncoder.encode(Chat.prefs(this).getString("session", ""), "UTF-8");
                con = (HttpURLConnection) new URL(Chat.server(this) + q).openConnection();
                con.setConnectTimeout(20000);
                con.setReadTimeout(80000); // the server sends a keep-alive every 25 s
                con.setRequestProperty("Accept", "text/event-stream");
                con.setRequestProperty("X-Lessn-Platform", "android");
                if (con.getResponseCode() == 401) { Chat.prefs(this).edit().putBoolean("enabled", false).apply(); break; }
                BufferedReader r = new BufferedReader(new InputStreamReader(con.getInputStream(), StandardCharsets.UTF_8));
                String line;
                StringBuilder data = new StringBuilder();
                while (running && (line = r.readLine()) != null) {
                    if (line.startsWith("data: ")) data.append(line.substring(6));
                    else if (line.isEmpty() && data.length() > 0) { handle(data.toString()); data.setLength(0); }
                }
            } catch (Exception ignored) { /* network gone / server restart: try again */ }
            finally { try { if (con != null) con.disconnect(); } catch (Exception ignored) { } }
            if (!running) break;
            wait = System.currentTimeMillis() - started > 60000 ? 2000 : Math.min(wait * 2, 60000);
            try { Thread.sleep(wait); } catch (InterruptedException e) { break; }
        }
        running = false;
        stopSelf();
    }

    private void handle(String json) {
        try {
            JSONObject ev = new JSONObject(json);
            String type = ev.optString("type");
            if ("hello".equals(type)) { Chat.prefs(this).edit().putLong("me", ev.optLong("me")).apply(); return; }
            if ("msg".equals(type) && !ev.optBoolean("muted") && Chat.prefs(this).getBoolean("enabled", false)) {
                JSONObject m = ev.optJSONObject("message");
                if (m != null && !Chat.appVisible) Chat.notifyMessage(this, m, ev.optString("convKind"), ev.optString("convName"));
                else if (m != null) Chat.prefs(this).edit().putLong("done:" + m.optString("conv"), m.optLong("id")).apply();
            }
            if ("read-self".equals(type)) Chat.clear(this, ev.optString("conv"));
            if ("call-ring".equals(type)) Chat.ring(this, ev);
            if ("call-end".equals(type)) Chat.endRing(this, ev.optString("conv"));
        } catch (Exception ignored) { }
    }

    @Override
    public void onDestroy() {
        running = false;
        try { if (con != null) con.disconnect(); } catch (Exception ignored) { }
        if (worker != null) worker.interrupt();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
