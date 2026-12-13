#include <jni.h>

/* 独立导出并按 32 字节对齐。JNI 桥也同样对齐，让 16/20 字节入口补丁
 * 有足够空间，不覆盖紧随其后的另一个函数。 */
__attribute__((visibility("default"), noinline, aligned(32)))
int demo_add(int left, int right) {
    return left + right;
}

JNIEXPORT __attribute__((aligned(32))) jint JNICALL
Java_dev_aidebug_examples_demo_MainActivity_nativeAdd(
        JNIEnv *env, jclass klass, jint left, jint right) {
    (void)env;
    (void)klass;
    return demo_add(left, right);
}
