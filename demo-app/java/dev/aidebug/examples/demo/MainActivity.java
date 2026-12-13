package dev.aidebug.examples.demo;

import android.app.Activity;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.IOException;

/** 用真实 libc open 和 Activity 重建触发两个 Hook。 */
public class MainActivity extends Activity {
    static { System.loadLibrary("aidebug_demo"); }

    private static native String nativeReadStatus() throws IOException;

    private TextView results;
    private int reads;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        int padding = (int)(24 * getResources().getDisplayMetrics().density);
        layout.setPadding(padding, padding, padding, padding);
        TextView title = new TextView(this);
        title.setText("aidebug Demo");
        title.setTextSize(28);
        layout.addView(title);
        TextView instructions = new TextView(this);
        instructions.setText("\n读取按钮通过 JNI 调用 libc open/read/close。\n重建按钮再次触发 Activity.onCreate。\n在日志中观察 Hook 和 Root Companion 的输出。\n");
        instructions.setTextSize(16);
        layout.addView(instructions);
        Button read = new Button(this);
        read.setText("读取 /proc/self/status");
        read.setOnClickListener(view -> update());
        layout.addView(read);
        Button recreate = new Button(this);
        recreate.setText("重建 Activity");
        recreate.setOnClickListener(view -> recreate());
        layout.addView(recreate);
        results = new TextView(this);
        results.setTextSize(14);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(results);
        layout.addView(scroll, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(layout);
        update();
    }

    private void update() {
        try {
            String status = nativeReadStatus();
            results.setText("成功读取次数：" + (++reads) + "\n\n" + status);
        } catch (IOException error) {
            results.setText("读取失败：" + error.getMessage());
        }
    }
}
