package app.lessn.timetable;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import androidx.core.app.RemoteInput;
import org.json.JSONObject;

/** "Reply" and "Mark as read" in a chat notification. */
public class ChatActionReceiver extends BroadcastReceiver {
    static final String ACTION_REPLY = "app.lessn.timetable.CHAT_REPLY";
    static final String ACTION_READ = "app.lessn.timetable.CHAT_READ";

    @Override
    public void onReceive(Context c, Intent i) {
        try { receive(c, i); } catch (Throwable e) { android.util.Log.w("Lessn", "receiver", e); }
    }

    private void receive(Context c, Intent i) {
        final String conv = i.getStringExtra("conv");
        if (conv == null) return;
        final PendingResult pr = goAsync();
        if (ACTION_REPLY.equals(i.getAction())) {
            Bundle r = RemoteInput.getResultsFromIntent(i);
            final String text = r != null && r.getCharSequence(Chat.KEY_REPLY) != null ? r.getCharSequence(Chat.KEY_REPLY).toString().trim() : "";
            if (text.isEmpty()) { pr.finish(); return; }
            Chat.addMine(c, conv, text);
            new Thread(() -> {
                try {
                    JSONObject j = Chat.http(c, "POST", "/api/convs/" + conv + "/messages", new JSONObject().put("text", text));
                    long id = j.optJSONObject("message") != null ? j.optJSONObject("message").optLong("id") : 0;
                    if (id > 0) { Chat.prefs(c).edit().putLong("done:" + conv, Math.max(id, Chat.prefs(c).getLong("done:" + conv, 0))).apply(); }
                    Chat.http(c, "POST", "/api/convs/" + conv + "/read", new JSONObject().put("upto", id));
                } catch (Exception e) {
                    Chat.addMine(c, conv, "⚠ " + Chat.label(c, "notSent", "Not sent. Open Lessn to try again."));
                } finally { pr.finish(); }
            }).start();
            return;
        }
        if (ACTION_READ.equals(i.getAction())) {
            final long upto = i.getLongExtra("upto", 0);
            Chat.clear(c, conv);
            new Thread(() -> {
                try { Chat.http(c, "POST", "/api/convs/" + conv + "/read", new JSONObject().put("upto", upto)); } catch (Exception ignored) { } finally { pr.finish(); }
            }).start();
            return;
        }
        pr.finish();
    }
}
