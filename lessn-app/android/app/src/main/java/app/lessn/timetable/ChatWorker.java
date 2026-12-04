package app.lessn.timetable;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONArray;
import org.json.JSONObject;

/** Every 15 minutes: new messages that the live connection missed (or when it is turned off). Also restarts it. */
public class ChatWorker extends Worker {
    public ChatWorker(@NonNull Context ctx, @NonNull WorkerParameters p) { super(ctx, p); }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        if (!Chat.enabled(c)) return Result.success();
        if (Chat.instant(c)) ChatService.start(c);
        if (Chat.appVisible) return Result.success();
        try {
            JSONObject j = Chat.http(c, "GET", "/api/convs", null);
            long me = j.optLong("me", Chat.prefs(c).getLong("me", -1));
            Chat.prefs(c).edit().putLong("me", me).apply();
            JSONArray convs = j.optJSONArray("convs");
            if (convs == null) return Result.success();
            for (int i = 0; i < convs.length(); i++) {
                JSONObject cv = convs.getJSONObject(i);
                JSONObject mine = cv.optJSONObject("me");
                if (cv.optInt("unread") <= 0 || mine == null || mine.optBoolean("muted")) continue;
                String id = cv.optString("id");
                long after = Math.max(mine.optLong("lastRead"), Chat.prefs(c).getLong("done:" + id, 0));
                JSONObject last = cv.optJSONObject("last");
                if (last == null || last.optLong("id") <= after) continue;
                JSONArray msgs = Chat.http(c, "GET", "/api/convs/" + id + "/messages?after=" + after, null).optJSONArray("messages");
                if (msgs == null) continue;
                for (int k = 0; k < msgs.length(); k++) Chat.notifyMessage(c, msgs.getJSONObject(k), cv.optString("kind"), "dm".equals(cv.optString("kind")) ? "" : cv.optString("name"));
            }
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        }
    }
}
