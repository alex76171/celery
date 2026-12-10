package app.lessn.timetable;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Home screen widgets. The app hands over its data (lessons of the next days, open homework, tests, labels in the
 * app's language) with setWidgetData(); the widgets work from that, also when the app is closed. They update every
 * 30 minutes and at the start / end of each lesson.
 */
public class WidgetData {
    static final String PREFS = "lessn_widgets";

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /** Called by the app: store the data and redraw every Lessn widget. */
    static void save(Context c, String json) {
        prefs(c).edit().putString("data", json).apply();
        updateAll(c);
    }

    static JSONObject data(Context c) {
        try { return new JSONObject(prefs(c).getString("data", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (Class<?> k : new Class<?>[] { TodayWidget.class, NextWidget.class, HomeworkWidget.class }) {
            int[] ids = m.getAppWidgetIds(new ComponentName(c, k));
            try { if (ids.length > 0) update(c, m, ids, k); } catch (Throwable e) { android.util.Log.w("Lessn", "widget", e); }
        }
    }

    static void update(Context c, AppWidgetManager m, int[] ids, Class<?> kind) {
        JSONObject d = data(c);
        for (int id : ids) {
            RemoteViews v;
            Bundle o = m.getAppWidgetOptions(id);
            int h = o != null ? o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0) : 0;
            try {
                if (kind == TodayWidget.class) v = today(c, d, h);
                else if (kind == NextWidget.class) v = next(c, d);
                else v = homework(c, d, h);
                m.updateAppWidget(id, v);
            } catch (Throwable e) { android.util.Log.w("Lessn", "widget " + id, e); }
        }
        try { scheduleNextTick(c, d); } catch (Throwable e) { android.util.Log.w("Lessn", "widget tick", e); }
    }

    // ------------------------------------------------------------ helpers
    static String label(JSONObject d, String key, String fallback) {
        JSONObject l = d.optJSONObject("labels");
        return l != null ? l.optString(key, fallback) : fallback;
    }
    static int dayKey(Calendar cal) { return cal.get(Calendar.YEAR) * 10000 + (cal.get(Calendar.MONTH) + 1) * 100 + cal.get(Calendar.DAY_OF_MONTH); }
    static Calendar fromKey(int k) { Calendar c = Calendar.getInstance(); c.set(k / 10000, (k / 100) % 100 - 1, k % 100, 0, 0, 0); return c; }
    static String hm(int min) { return String.format(Locale.ROOT, "%02d:%02d", min / 60, min % 60); }
    static int color(String s, int fallback) { try { return Color.parseColor(s); } catch (Exception e) { return fallback; } }
    static int nowMin() { Calendar n = Calendar.getInstance(); return n.get(Calendar.HOUR_OF_DAY) * 60 + n.get(Calendar.MINUTE); }

    static PendingIntent open(Context c, String target, int req) {
        Intent i = new Intent(c, MainActivity.class).putExtra("lessn_open", target).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** "Today", "Tomorrow" or the weekday. */
    static String dayName(JSONObject d, int key) {
        Calendar today = Calendar.getInstance();
        int t = dayKey(today);
        today.add(Calendar.DAY_OF_MONTH, 1);
        if (key == t) return label(d, "today", "Today");
        if (key == dayKey(today)) return label(d, "tomorrow", "Tomorrow");
        return new SimpleDateFormat("EEEE", Locale.getDefault()).format(fromKey(key).getTime());
    }
    static String dueText(JSONObject d, int key) {
        int t = dayKey(Calendar.getInstance());
        if (key < t) return label(d, "overdue", "overdue");
        long days = Math.round((fromKey(key).getTimeInMillis() - fromKey(t).getTimeInMillis()) / 86_400_000.0);
        if (days == 0) return label(d, "today", "Today");
        if (days == 1) return label(d, "tomorrow", "Tomorrow");
        if (days < 7) return new SimpleDateFormat("EEE", Locale.getDefault()).format(fromKey(key).getTime());
        return label(d, "inDays", "in {n} days").replace("{n}", String.valueOf(days));
    }

    /** The lessons still to come: today's (not over yet) or else the next school day's. */
    static class Day { int key; List<JSONObject> lessons = new ArrayList<>(); }
    static Day upcoming(JSONObject d) {
        JSONObject days = d.optJSONObject("days");
        Day out = new Day();
        if (days == null) return out;
        Calendar cal = Calendar.getInstance();
        int now = nowMin();
        for (int i = 0; i < 8; i++) {
            int k = dayKey(cal);
            JSONArray arr = days.optJSONArray(String.valueOf(k));
            if (arr != null && arr.length() > 0) {
                List<JSONObject> list = new ArrayList<>();
                for (int j = 0; j < arr.length(); j++) {
                    JSONObject l = arr.optJSONObject(j);
                    if (l == null) continue;
                    if (i == 0 && l.optInt("e") <= now) continue;
                    list.add(l);
                }
                if (!list.isEmpty()) { out.key = k; out.lessons = list; return out; }
            }
            cal.add(Calendar.DAY_OF_MONTH, 1);
        }
        return out;
    }

    // ------------------------------------------------------------ Today: the rest of the day as a list
    static RemoteViews today(Context c, JSONObject d, int heightDp) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
        v.setOnClickPendingIntent(R.id.w_root, open(c, "today", 101));
        Day day = upcoming(d);
        v.removeAllViews(R.id.w_list);
        int accent = color(d.optString("accent"), 0xFF6D4AFF);
        if (d.length() == 0) {
            v.setTextViewText(R.id.w_title, "Lessn");
            v.setTextViewText(R.id.w_sub, "");
            v.setTextViewText(R.id.w_empty, label(d, "openApp", "Open Lessn once to load your timetable."));
            v.setViewVisibility(R.id.w_empty, View.VISIBLE);
            return v;
        }
        String date = day.key == 0 ? "" : new SimpleDateFormat("EEE d MMM", Locale.getDefault()).format(fromKey(day.key).getTime());
        v.setTextViewText(R.id.w_title, day.key == 0 ? label(d, "today", "Today") : dayName(d, day.key));
        v.setTextViewText(R.id.w_sub, date);
        if (day.lessons.isEmpty()) {
            v.setTextViewText(R.id.w_empty, label(d, "noLessons", "No lessons coming up"));
            v.setViewVisibility(R.id.w_empty, View.VISIBLE);
            return v;
        }
        v.setViewVisibility(R.id.w_empty, View.GONE);
        int max = heightDp > 0 ? Math.max(2, Math.min(8, (heightDp - 56) / 34)) : 5;
        int now = nowMin();
        boolean isToday = day.key == dayKey(Calendar.getInstance());
        for (int i = 0; i < Math.min(max, day.lessons.size()); i++) {
            JSONObject l = day.lessons.get(i);
            RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_row);
            boolean cancelled = "cancelled".equals(l.optString("x"));
            boolean changed = "changed".equals(l.optString("x"));
            boolean running = isToday && l.optInt("s") <= now && l.optInt("e") > now;
            r.setTextViewText(R.id.r_time, hm(l.optInt("s")));
            r.setTextViewText(R.id.r_subj, (running ? "● " : "") + l.optString("n"));
            String room = l.optString("r");
            r.setTextViewText(R.id.r_room, cancelled ? label(d, "cancelled", "cancelled") : room);
            r.setInt(R.id.r_bar, "setColorFilter", cancelled ? 0xFF9AA0AE : color(l.optString("c"), accent));
            r.setTextColor(R.id.r_room, cancelled ? 0xFFE5484D : changed ? 0xFFE08A00 : c.getResources().getColor(R.color.widget_text2, c.getTheme()));
            if (cancelled) r.setInt(R.id.r_subj, "setPaintFlags", android.graphics.Paint.STRIKE_THRU_TEXT_FLAG | android.graphics.Paint.ANTI_ALIAS_FLAG);
            v.addView(R.id.w_list, r);
        }
        int rest = day.lessons.size() - max;
        if (rest > 0) {
            RemoteViews more = new RemoteViews(c.getPackageName(), R.layout.widget_more);
            more.setTextViewText(R.id.m_text, label(d, "more", "+{n} more").replace("{n}", String.valueOf(rest)));
            v.addView(R.id.w_list, more);
        }
        return v;
    }

    // ------------------------------------------------------------ Next: now / next lesson, big
    static RemoteViews next(Context c, JSONObject d) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_next);
        v.setOnClickPendingIntent(R.id.w_root, open(c, "today", 102));
        Day day = upcoming(d);
        JSONObject l = null;
        for (JSONObject x : day.lessons) if (!"cancelled".equals(x.optString("x"))) { l = x; break; }
        if (l == null) {
            v.setTextViewText(R.id.n_kicker, d.length() == 0 ? "Lessn" : label(d, "free", "Free"));
            v.setTextViewText(R.id.n_subj, d.length() == 0 ? label(d, "openApp", "Open Lessn once") : label(d, "noLessons", "No lessons coming up"));
            v.setTextViewText(R.id.n_meta, "");
            v.setViewVisibility(R.id.n_progress, View.GONE);
            v.setTextViewText(R.id.n_then, "");
            return v;
        }
        boolean isToday = day.key == dayKey(Calendar.getInstance());
        int now = nowMin();
        boolean running = isToday && l.optInt("s") <= now;
        v.setTextViewText(R.id.n_kicker, running ? label(d, "now", "Now") : isToday ? label(d, "next", "Next") : dayName(d, day.key));
        v.setTextViewText(R.id.n_subj, l.optString("n"));
        String room = l.optString("r");
        v.setTextViewText(R.id.n_meta, hm(l.optInt("s")) + " – " + hm(l.optInt("e")) + (room.isEmpty() ? "" : "  ·  " + room));
        v.setInt(R.id.n_accent, "setColorFilter", color(l.optString("c"), color(d.optString("accent"), 0xFF6D4AFF)));
        if (running) {
            int len = Math.max(1, l.optInt("e") - l.optInt("s"));
            v.setViewVisibility(R.id.n_progress, View.VISIBLE);
            v.setProgressBar(R.id.n_progress, len, Math.max(0, now - l.optInt("s")), false);
        } else v.setViewVisibility(R.id.n_progress, View.GONE);
        // the lesson after it
        int idx = day.lessons.indexOf(l);
        String then = "";
        for (int i = idx + 1; i < day.lessons.size(); i++) {
            JSONObject x = day.lessons.get(i);
            if ("cancelled".equals(x.optString("x")) || x.optString("n").equals(l.optString("n"))) continue;
            then = label(d, "then", "Then") + ": " + x.optString("n") + " · " + hm(x.optInt("s"));
            break;
        }
        v.setTextViewText(R.id.n_then, then);
        return v;
    }

    // ------------------------------------------------------------ Homework & tests
    static RemoteViews homework(Context c, JSONObject d, int heightDp) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_hw);
        v.setOnClickPendingIntent(R.id.w_root, open(c, "tasks", 103));
        v.removeAllViews(R.id.w_list);
        JSONArray hw = d.optJSONArray("hw");
        int n = hw == null ? 0 : hw.length();
        v.setTextViewText(R.id.w_title, label(d, "homework", "Homework"));
        v.setTextViewText(R.id.w_sub, n == 0 ? "" : label(d, "open", "{n} open").replace("{n}", String.valueOf(n)));
        int accent = color(d.optString("accent"), 0xFF6D4AFF);
        if (n == 0) {
            v.setTextViewText(R.id.w_empty, d.length() == 0 ? label(d, "openApp", "Open Lessn once to load your homework.") : label(d, "allDone", "All done 🎉"));
            v.setViewVisibility(R.id.w_empty, View.VISIBLE);
        } else {
            v.setViewVisibility(R.id.w_empty, View.GONE);
            int max = heightDp > 0 ? Math.max(1, Math.min(7, (heightDp - 96) / 36)) : 3;
            int today = dayKey(Calendar.getInstance());
            for (int i = 0; i < Math.min(max, n); i++) {
                JSONObject h = hw.optJSONObject(i);
                RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_hw_row);
                r.setTextViewText(R.id.h_text, h.optString("t"));
                int due = h.optInt("d");
                r.setTextViewText(R.id.h_meta, h.optString("n") + (due > 0 ? "  ·  " + dueText(d, due) : ""));
                r.setTextColor(R.id.h_meta, due > 0 && due < today ? 0xFFE5484D : c.getResources().getColor(R.color.widget_text2, c.getTheme()));
                r.setInt(R.id.h_dot, "setColorFilter", color(h.optString("c"), accent));
                v.addView(R.id.w_list, r);
            }
        }
        // next test
        JSONArray ex = d.optJSONArray("exams");
        JSONObject e = null;
        int today = dayKey(Calendar.getInstance());
        if (ex != null) for (int i = 0; i < ex.length(); i++) { JSONObject x = ex.optJSONObject(i); if (x != null && x.optInt("d") >= today) { e = x; break; } }
        if (e != null) {
            v.setViewVisibility(R.id.w_exam, View.VISIBLE);
            v.setTextViewText(R.id.w_exam_text, label(d, "nextTest", "Next test") + ": " + e.optString("n") + (e.optString("t").isEmpty() ? "" : " · " + e.optString("t")));
            v.setTextViewText(R.id.w_exam_when, dueText(d, e.optInt("d")));
        } else v.setViewVisibility(R.id.w_exam, View.GONE);
        return v;
    }

    // ------------------------------------------------------------ redraw at the next lesson start / end
    static void scheduleNextTick(Context c, JSONObject d) {
        try {
            Day day = upcoming(d);
            Calendar today = Calendar.getInstance();
            if (day.key != dayKey(today)) return;
            int now = nowMin();
            int next = 24 * 60;
            for (JSONObject l : day.lessons) {
                if (l.optInt("s") > now) next = Math.min(next, l.optInt("s"));
                if (l.optInt("e") > now) next = Math.min(next, l.optInt("e"));
            }
            if (next >= 24 * 60) return;
            Calendar at = Calendar.getInstance();
            at.set(Calendar.HOUR_OF_DAY, next / 60); at.set(Calendar.MINUTE, next % 60); at.set(Calendar.SECOND, 5);
            Intent i = new Intent(c, TodayWidget.class).setAction(TodayWidget.ACTION_TICK);
            PendingIntent pi = PendingIntent.getBroadcast(c, 199, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            if (am != null) am.setAndAllowWhileIdle(AlarmManager.RTC, at.getTimeInMillis(), pi);
        } catch (Exception ignored) { }
    }
}
