package com.kuberflow.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;

import android.content.ComponentName;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import com.google.androidbrowserhelper.trusted.LauncherActivity;
import com.google.androidbrowserhelper.trusted.ManageDataLauncherActivity;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;

/** Opens the app the way the home screen icon does, using the real manifest, and checks where it goes. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class LaunchTest {
    @Test
    public void iconOpensTheWebApp() {
        var app = RuntimeEnvironment.getApplication();
        var packages = Shadows.shadowOf(app.getPackageManager());
        // A phone with a browser that cannot show Trusted Web Activities: the app then opens a Custom Tab directly.
        var browser = new ComponentName("com.example.browser", "com.example.browser.Main");
        packages.addActivityIfNotPresent(browser);
        var web = new IntentFilter(Intent.ACTION_VIEW);
        web.addCategory(Intent.CATEGORY_BROWSABLE);
        web.addCategory(Intent.CATEGORY_DEFAULT);
        web.addDataScheme("https");
        web.addDataScheme("http");
        packages.addIntentFilterForActivity(browser, web);

        var icon = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        var activity = Robolectric.buildActivity(LauncherActivity.class, icon).setup().get();

        Intent opened = Shadows.shadowOf(activity).getNextStartedActivity();
        assertNotNull("nothing was opened", opened);
        assertEquals(Uri.parse("https://kuberflow.vercel.app/app"), opened.getData());
    }

    /** The launcher enables this activity on every start; a real phone crashes if the manifest does not declare it. */
    @Test
    public void siteSettingsActivityIsDeclared() throws Exception {
        var app = RuntimeEnvironment.getApplication();
        assertNotNull(app.getPackageManager().getActivityInfo(new ComponentName(app, ManageDataLauncherActivity.class), 0));
    }
}
