package ch.lizge.sondra;

/** „Neue Kapitel“ — what came out this week and is not read yet (Widgets.java). */
public class WidgetNew extends Widgets.Provider {
    @Override
    String kind() {
        return Widgets.FRESH;
    }
}
