package app.lessn.timetable;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

/** Lessn home screen widget (see WidgetData). */
public class HomeworkWidget extends AppWidgetProvider {
    static final String ACTION_TICK = "app.lessn.timetable.WIDGET_TICK";
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { WidgetData.update(c, m, ids, HomeworkWidget.class); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { WidgetData.update(c, m, new int[] { id }, HomeworkWidget.class); }
    @Override public void onReceive(Context c, Intent i) {
        if (ACTION_TICK.equals(i.getAction())) { WidgetData.updateAll(c); return; }
        super.onReceive(c, i);
    }
}
