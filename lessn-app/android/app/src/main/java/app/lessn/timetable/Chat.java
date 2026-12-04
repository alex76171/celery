package app.lessn.timetable;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Lessn messenger notifications: one notification per chat (like WhatsApp) with the last messages,
 * "Reply" right in the notification and "Mark as read". Fed by ChatService (live) and ChatWorker (every 15 min).
 */
public final class Chat {
    static final String PREFS = "lessn_chat";
    static final String CH_MSG = "chat_messages_quiet";
    static final String CH_CALL = "chat_calls";
    static final String CH_LIVE = "chat_connection";
    static final String GROUP = "lessn_chats";
    static final String KEY_REPLY = "reply";
    /** Set by the app: is it on screen, and which chat is open (no notification for that one). */
    static volatile boolean appVisible = false;
    static volatile String activeConv = null;

    private Chat() {}

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    static boolean enabled(Context c) { SharedPreferences p = prefs(c); return p.getBoolean("enabled", false) && p.getString("session", null) != null; }
    static boolean instant(Context c) { return enabled(c) && prefs(c).getBoolean("instant", true); }
    static String label(Context c, String key, String fallback) {
        try { return new JSONObject(prefs(c).getString("labels", "{}")).optString(key, fallback); } catch (Exception e) { return fallback; }
    }

    static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        NotificationChannel m = new NotificationChannel(CH_MSG, label(ctx, "chMessages", "Messages"), NotificationManager.IMPORTANCE_HIGH);
        m.enableVibration(false); m.setVibrationPattern(new long[] { 0 });
        nm.createNotificationChannel(m);
        NotificationChannel call = new NotificationChannel(CH_CALL, label(ctx, "chCalls", "Calls"), NotificationManager.IMPORTANCE_HIGH);
        call.enableVibration(false); call.setVibrationPattern(new long[] { 0 });
        nm.createNotificationChannel(call);
        NotificationChannel live = new NotificationChannel(CH_LIVE, label(ctx, "chLive", "Chat connection (can be hidden)"), NotificationManager.IMPORTANCE_MIN);
        live.setShowBadge(false);
        nm.createNotificationChannel(live);
    }

    // ------------------------------------------------------------ server
    static String server(Context c) { return prefs(c).getString("server", ""); }
    static JSONObject http(Context c, String method, String path, JSONObject body) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(server(c) + path).openConnection();
        con.setRequestMethod(method);
        con.setConnectTimeout(15000); con.setReadTimeout(20000);
        con.setRequestProperty("Authorization", "Bearer " + prefs(c).getString("session", ""));
        con.setRequestProperty("X-Lessn-Platform", "android");
        con.setRequestProperty("X-Lessn-Version", prefs(c).getString("version", ""));
        con.setRequestProperty("Accept", "application/json");
        if (body != null) {
            con.setDoOutput(true);
            con.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = con.getOutputStream()) { o.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
        }
        int code = con.getResponseCode();
        InputStream in = code >= 400 ? con.getErrorStream() : con.getInputStream();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (in != null) { byte[] b = new byte[8192]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); in.close(); }
        if (code == 401) { prefs(c).edit().putBoolean("enabled", false).apply(); throw new Exception("signed out"); }
        if (code >= 400) throw new Exception("HTTP " + code);
        String s = out.toString("UTF-8");
        return s.isEmpty() ? new JSONObject() : new JSONObject(s);
    }

    // ------------------------------------------------------------ notifications
    static int notifId(String conv) { return 50000 + (conv.hashCode() & 0x7fff); }
    static String preview(Context c, JSONObject m) {
        String kind = m.optString("kind", "text");
        String text = m.optString("text", "");
        if (m.optBoolean("deleted")) return label(c, "deleted", "Message deleted");
        switch (kind) {
            case "image": return "📷 " + (text.isEmpty() ? label(c, "photo", "Photo") : text);
            case "video": return "🎬 " + label(c, "video", "Video");
            case "voice": return "🎤 " + label(c, "voice", "Voice message");
            case "file": { JSONObject f = m.optJSONObject("file"); return "📎 " + (f != null ? f.optString("name", "File") : "File"); }
            case "poll": { JSONObject meta = m.optJSONObject("meta"); return "📊 " + (meta != null ? meta.optString("question", "Poll") : "Poll"); }
            case "call": return "📞 " + label(c, "missedCall", "Missed call");
            default: return text;
        }
    }

    /** A new message from someone else: add it to that chat's notification. */
    static synchronized void notifyMessage(Context c, JSONObject m, String convKind, String convName) {
        String conv = m.optString("conv");
        long id = m.optLong("id");
        SharedPreferences p = prefs(c);
        if (conv.isEmpty() || id <= p.getLong("done:" + conv, 0)) return;
        JSONObject from = m.optJSONObject("from");
        if (from == null || from.optLong("id") == p.getLong("me", -1)) return;
        if ("system".equals(m.optString("kind"))) return;
        if (appVisible && conv.equals(activeConv)) return;
        p.edit().putLong("done:" + conv, id).apply();
        try {
            JSONArray hist = new JSONArray(p.getString("hist:" + conv, "[]"));
            hist.put(new JSONObject().put("n", from.optString("name")).put("t", preview(c, m)).put("ts", m.optLong("created", System.currentTimeMillis())).put("id", id));
            while (hist.length() > 7) hist.remove(0);
            p.edit().putString("hist:" + conv, hist.toString()).putString("kind:" + conv, convKind == null ? "" : convKind).putString("name:" + conv, convName == null ? "" : convName).putLong("last:" + conv, id).apply();
            show(c, conv);
        } catch (Exception ignored) { }
    }

    static void show(Context c, String conv) throws Exception {
        ensureChannels(c);
        SharedPreferences p = prefs(c);
        JSONArray hist = new JSONArray(p.getString("hist:" + conv, "[]"));
        if (hist.length() == 0) return;
        boolean group = !"dm".equals(p.getString("kind:" + conv, "dm"));
        Person me = new Person.Builder().setName(label(c, "you", "You")).setKey("me").build();
        NotificationCompat.MessagingStyle st = new NotificationCompat.MessagingStyle(me);
        String title = group ? p.getString("name:" + conv, "") : hist.getJSONObject(hist.length() - 1).optString("n");
        if (group) st.setConversationTitle(title).setGroupConversation(true);
        for (int i = 0; i < hist.length(); i++) {
            JSONObject h = hist.getJSONObject(i);
            Person who = h.optBoolean("mine") ? null : new Person.Builder().setName(h.optString("n")).setKey(h.optString("n")).build();
            st.addMessage(h.optString("t"), h.optLong("ts"), who);
        }
        int nid = notifId(conv);
        Intent reply = new Intent(c, ChatActionReceiver.class).setAction(ChatActionReceiver.ACTION_REPLY).putExtra("conv", conv);
        PendingIntent replyPi = PendingIntent.getBroadcast(c, nid, reply, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
        NotificationCompat.Action replyA = new NotificationCompat.Action.Builder(R.drawable.ic_stat_lessn, label(c, "reply", "Reply"), replyPi)
            .addRemoteInput(new RemoteInput.Builder(KEY_REPLY).setLabel(label(c, "message", "Message")).build())
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).setAllowGeneratedReplies(true).build();
        Intent read = new Intent(c, ChatActionReceiver.class).setAction(ChatActionReceiver.ACTION_READ).putExtra("conv", conv).putExtra("upto", p.getLong("last:" + conv, 0));
        PendingIntent readPi = PendingIntent.getBroadcast(c, nid + 1, read, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Action readA = new NotificationCompat.Action.Builder(R.drawable.ic_stat_lessn, label(c, "markRead", "Mark as read"), readPi)
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ).setShowsUserInterface(false).build();
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_MSG)
            .setSmallIcon(R.drawable.ic_stat_lessn)
            .setColor(0xFF6D4AFF)
            .setStyle(st)
            .setContentTitle(title)
            .setContentText(hist.getJSONObject(hist.length() - 1).optString("t"))
            .setNumber(hist.length())
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(Notifs.openApp(c, "chat:" + conv))
            .setAutoCancel(true)
            .setOnlyAlertOnce(false)
            .setVibrate(new long[] { 0 })
            .setGroup(GROUP)
            .addAction(replyA).addAction(readA);
        try {
            NotificationManagerCompat nm = NotificationManagerCompat.from(c);
            nm.notify(nid, b.build());
            // a summary keeps several chats together in the shade
            NotificationCompat.Builder sum = new NotificationCompat.Builder(c, CH_MSG).setSmallIcon(R.drawable.ic_stat_lessn).setColor(0xFF6D4AFF)
                .setContentTitle("Lessn").setGroup(GROUP).setGroupSummary(true).setAutoCancel(true).setSilent(true).setContentIntent(Notifs.openApp(c, "msgs"));
            nm.notify(49999, sum.build());
        } catch (SecurityException ignored) { }
    }

    /** The chat was read (here, on the PC, or with "Mark as read"): the notification goes away. */
    static void clear(Context c, String conv) {
        prefs(c).edit().remove("hist:" + conv).apply();
        NotificationManagerCompat.from(c).cancel(notifId(conv));
    }
    static void clearAll(Context c) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit();
        for (String k : p.getAll().keySet()) if (k.startsWith("hist:")) { NotificationManagerCompat.from(c).cancel(notifId(k.substring(5))); e.remove(k); }
        e.apply();
        NotificationManagerCompat.from(c).cancel(49999);
    }

    /** My reply from the notification shows up in it right away. */
    static void addMine(Context c, String conv, String text) {
        SharedPreferences p = prefs(c);
        try {
            JSONArray hist = new JSONArray(p.getString("hist:" + conv, "[]"));
            hist.put(new JSONObject().put("n", label(c, "you", "You")).put("t", text).put("ts", System.currentTimeMillis()).put("mine", true));
            while (hist.length() > 7) hist.remove(0);
            p.edit().putString("hist:" + conv, hist.toString()).apply();
            show(c, conv);
        } catch (Exception ignored) { }
    }

    static void ring(Context c, JSONObject ev) {
        if (appVisible) return;
        ensureChannels(c);
        JSONObject from = ev.optJSONObject("from");
        String conv = ev.optString("conv");
        String who = from != null ? from.optString("name") : "Lessn";
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_CALL)
            .setSmallIcon(R.drawable.ic_stat_lessn).setColor(0xFF22C55E)
            .setContentTitle(who)
            .setContentText(ev.optBoolean("video") ? label(c, "videoCall", "Lessn video call") : label(c, "call", "Lessn call"))
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setContentIntent(Notifs.openApp(c, "chat:" + conv))
            .setFullScreenIntent(Notifs.openApp(c, "chat:" + conv), true)
            .setAutoCancel(true).setTimeoutAfter(45000).setVibrate(new long[] { 0 })
            .addAction(R.drawable.ic_stat_lessn, label(c, "answer", "Answer"), Notifs.openApp(c, "chat:" + conv));
        try { NotificationManagerCompat.from(c).notify(notifId(conv) + 7, b.build()); } catch (SecurityException ignored) { }
    }
    static void endRing(Context c, String conv) { NotificationManagerCompat.from(c).cancel(notifId(conv) + 7); }
}
