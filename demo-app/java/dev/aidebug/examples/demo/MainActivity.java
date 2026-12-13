package dev.aidebug.examples.demo;

import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** 每两秒调用真实 Java 与 Native 方法，供示例脚本观察和修改返回值。 */
public class MainActivity extends Activity {
    static { System.loadLibrary("aidebug_demo"); }

    private static volatile int javaCalls;
    public static int javaAdd(int left, int right) {
        javaCalls++;
        return left + right;
    }
    public static native int nativeAdd(int left, int right);

    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView results;
    private final Runnable tick = new Runnable() {
        public void run() {
            update();
            handler.postDelayed(this, 2000);
        }
    };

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
        instructions.setText("\n每两秒执行一次 7 + 5。\n正常结果都是 12；加载 Hook 示例后会变为 112。\n");
        instructions.setTextSize(16);
        layout.addView(instructions);
        results = new TextView(this);
        results.setTextSize(20);
        layout.addView(results);
        Button execute = new Button(this);
        execute.setText("执行一次");
        execute.setOnClickListener(view -> update());
        layout.addView(execute);
        setContentView(layout);
    }

    private void update() {
        int java = javaAdd(7, 5);
        int nativeResult = nativeAdd(7, 5);
        results.setText("调用次数：" + javaCalls +
            "\nJava javaAdd(7, 5) = " + java +
            "\nNative demo_add(7, 5) = " + nativeResult);
    }

    @Override protected void onResume() {
        super.onResume();
        handler.post(tick);
    }

    @Override protected void onPause() {
        handler.removeCallbacks(tick);
        super.onPause();
    }
}
