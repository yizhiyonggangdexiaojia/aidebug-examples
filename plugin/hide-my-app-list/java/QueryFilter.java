package dev.aidebug.hma;

import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.ResolveInfo;
import android.os.Binder;
import android.os.SystemClock;
import java.lang.reflect.Method;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import org.json.JSONArray;
import org.json.JSONObject;

/** 模块私有的批量过滤器。规则实例随脚本释放；不修改系统的可见性缓存。 */
public final class QueryFilter {
    private static final long CACHE_TTL = 15000;
    private static final long MANAGER_RETRY_MS = 500;
    private final Map<String, Rule> rules = new HashMap<>();
    private final Set<String> exempt = new HashSet<>();
    private final ConcurrentHashMap<Integer, Callers> callers = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Class<?>, Method> uidMethods = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Class<?>, Method> listMethods = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Class<?>, Method> nameMethods = new ConcurrentHashMap<>();
    private final Method getPackageManager;
    private volatile Object packageManager;
    private final AtomicLong managerRetryAt = new AtomicLong();
    private final Callers unavailable = new Callers(0, new String[0], rules);
    private final Method getPackagesForUid;
    private final AtomicLong calls = new AtomicLong(), listCalls = new AtomicLong();
    private final AtomicLong intentCalls = new AtomicLong(), filtered = new AtomicLong();
    private final AtomicLong intentFiltered = new AtomicLong(), errors = new AtomicLong();

    private static final class Rule {
        final Set<String> hide = new HashSet<>();
        final boolean all, aggressive;
        Rule(JSONObject value) throws Exception {
            all = value.getBoolean("all");
            aggressive = value.getBoolean("aggressiveFilter");
            Iterator<String> names = value.getJSONObject("hide").keys();
            while (names.hasNext()) hide.add(names.next());
        }
    }

    private static final class Callers {
        final long at;
        final String[] names;
        final Rule[] rules;
        final boolean active, aggressive;
        Callers(long at, String[] names, Map<String, Rule> table) {
            this.at = at;
            this.names = names;
            rules = new Rule[names.length];
            boolean any = false, intent = false;
            for (int i = 0; i < names.length; i++) {
                Rule rule = table.containsKey(names[i]) ? table.get(names[i]) : table.get("*");
                rules[i] = rule;
                any |= rule != null;
                intent |= rule != null && rule.aggressive;
            }
            active = any;
            aggressive = intent;
        }
    }

    public QueryFilter(String normalized) throws Exception {
        JSONObject config = new JSONObject(normalized);
        JSONObject table = config.getJSONObject("rules");
        Iterator<String> keys = table.keys();
        while (keys.hasNext()) {
            String caller = keys.next();
            rules.put(caller, new Rule(table.getJSONObject(caller)));
        }
        JSONArray exceptions = config.getJSONArray("exempt");
        for (int i = 0; i < exceptions.length(); i++) exempt.add(exceptions.getString(i));
        // system_server 可能早于 package 服务发布就加载模块，只解析接口，不在构造时获取实例。
        getPackageManager = Class.forName("android.app.AppGlobals").getMethod("getPackageManager");
        getPackagesForUid = getPackageManager.getReturnType().getMethod("getPackagesForUid", int.class);
        getPackagesForUid.setAccessible(true);
    }

    private Object resolvePackageManager(long now) throws Exception {
        Object manager = packageManager;
        if (manager != null) return manager;

        // 不阻塞 system_server：获取中或退避期内的其他查询沿用系统结果。
        long retryAt = managerRetryAt.get();
        if (now < retryAt || !managerRetryAt.compareAndSet(retryAt, Long.MAX_VALUE))
            return packageManager;
        try {
            if (packageManager == null) packageManager = getPackageManager.invoke(null);
            return packageManager;
        } finally {
            managerRetryAt.set(packageManager == null ? SystemClock.uptimeMillis() + MANAGER_RETRY_MS : 0);
        }
    }

    private Callers callers(Object computer, int uid) throws Exception {
        long now = SystemClock.uptimeMillis();
        Callers cached = callers.get(uid);
        if (cached != null && now - cached.at < CACHE_TTL) return cached;
        String[] names = null;
        if (computer != null) {
            Class<?> type = computer.getClass();
            Method method = uidMethods.get(type);
            if (method == null) {
                try {
                    method = type.getMethod("getPackagesForUid", int.class);
                    method.setAccessible(true);
                } catch (NoSuchMethodException unavailable) {
                    method = getPackagesForUid;
                }
                uidMethods.put(type, method);
            }
            if (method != getPackagesForUid) names = (String[]) method.invoke(computer, uid);
        }
        if (names == null || names.length == 0) {
            Object manager = resolvePackageManager(now);
            if (manager == null) return unavailable; // 临时空值不进入 UID 缓存。
            names = (String[]) getPackagesForUid.invoke(manager, uid);
        }
        if (names == null) names = new String[0];
        cached = new Callers(now, names, rules);
        // 回收过期 UID，避免长时间运行把临时/隔离 UID 永久留在表中。
        if (callers.size() >= 1024) {
            for (Map.Entry<Integer, Callers> item : callers.entrySet()) {
                if (now - item.getValue().at >= CACHE_TTL) callers.remove(item.getKey(), item.getValue());
            }
        }
        callers.put(uid, cached);
        return cached;
    }

    private boolean hidden(Callers caller, String target, boolean intent) {
        if (target == null || target.isEmpty()) return false;
        for (int i = 0; i < caller.names.length; i++) {
            Rule rule = caller.rules[i];
            if (rule == null || target.equals(caller.names[i]) || (intent && !rule.aggressive)) continue;
            if (rule.hide.contains(target)) return true;
            if (rule.all && !exempt.contains(target) && !target.equals("android") &&
                !target.startsWith("android.") && !target.startsWith("com.android.") &&
                !target.startsWith("com.google.")) return true;
        }
        return false;
    }

    public boolean onFilter(boolean original, Object computer, int uid, Object target) throws Exception {
        calls.incrementAndGet();
        if (original) return true;
        try {
            boolean hide = filter(computer, uid, target);
            if (hide) filtered.incrementAndGet();
            return hide;
        } catch (Exception failure) {
            errors.incrementAndGet();
            throw failure;
        }
    }

    public boolean onFilterLegacy(boolean original, int uid, Object target) throws Exception {
        return onFilter(original, null, uid, target);
    }

    public void onList(Object slice) throws Exception {
        listCalls.incrementAndGet();
        try { filtered.addAndGet(filterList(slice)); }
        catch (Exception failure) { errors.incrementAndGet(); throw failure; }
    }

    public void onIntent(Object list, int uid) throws Exception {
        intentCalls.incrementAndGet();
        try {
            int count = filterIntent((List<?>) list, uid);
            filtered.addAndGet(count);
            intentFiltered.addAndGet(count);
        } catch (Exception failure) { errors.incrementAndGet(); throw failure; }
    }

    public String stats() throws Exception {
        return new JSONObject().put("calls", calls.get()).put("listCalls", listCalls.get())
            .put("intentCalls", intentCalls.get()).put("filtered", filtered.get())
            .put("intentFiltered", intentFiltered.get()).put("errors", errors.get()).toString();
    }

    public boolean filter(Object computer, int uid, Object target) throws Exception {
        if (uid < 10000 || target == null) return false;
        Callers caller = callers(computer, uid);
        if (!caller.active) return false;
        Class<?> type = target.getClass();
        Method getter = nameMethods.get(type);
        if (getter == null) {
            getter = type.getMethod("getPackageName");
            getter.setAccessible(true);
            nameMethods.put(type, getter);
        }
        return hidden(caller, (String) getter.invoke(target), false);
    }

    public int filterList(Object slice) throws Exception {
        int uid = Binder.getCallingUid();
        if (slice == null || uid < 10000) return 0;
        Callers caller = callers(null, uid);
        if (!caller.active) return 0;
        Class<?> type = slice.getClass();
        Method getter = listMethods.get(type);
        if (getter == null) {
            getter = type.getMethod("getList");
            getter.setAccessible(true);
            listMethods.put(type, getter);
        }
        return filterResults((List<?>) getter.invoke(slice), caller, false);
    }

    public int filterIntent(List<?> list, int uid) throws Exception {
        if (list == null || uid < 10000) return 0;
        Callers caller = callers(null, uid);
        return caller.aggressive ? filterResults(list, caller, true) : 0;
    }

    private int filterResults(List<?> list, Callers caller, boolean intent) {
        int removed = 0;
        for (int i = list.size() - 1; i >= 0; i--) {
            Object item = list.get(i);
            String target = null;
            if (intent && item instanceof ResolveInfo) {
                ResolveInfo info = (ResolveInfo) item;
                if (info.activityInfo != null) target = info.activityInfo.packageName;
                else if (info.serviceInfo != null) target = info.serviceInfo.packageName;
                else if (info.providerInfo != null) target = info.providerInfo.packageName;
                else target = info.resolvePackageName;
            } else if (item instanceof PackageInfo) target = ((PackageInfo) item).packageName;
            else if (item instanceof ApplicationInfo) target = ((ApplicationInfo) item).packageName;
            if (hidden(caller, target, intent)) {
                list.remove(i);
                removed++;
            }
        }
        return removed;
    }
}
