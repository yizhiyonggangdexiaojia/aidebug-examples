#include <jni.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static void throw_io_error(JNIEnv *env, const char *operation, int error) {
    char message[256];
    snprintf(message, sizeof(message), "%s: %s", operation, strerror(error));
    jclass type = (*env)->FindClass(env, "java/io/IOException");
    if (type != NULL) {
        (*env)->ThrowNew(env, type, message);
        (*env)->DeleteLocalRef(env, type);
    }
}

JNIEXPORT jstring JNICALL
Java_dev_aidebug_examples_demo_MainActivity_nativeReadStatus(
        JNIEnv *env, jclass klass) {
    (void)klass;
    int fd = open("/proc/self/status", O_RDONLY);
    if (fd < 0) {
        throw_io_error(env, "open", errno);
        return NULL;
    }

    char *text = NULL;
    size_t length = 0;
    char chunk[4096];
    for (;;) {
        ssize_t count = read(fd, chunk, sizeof(chunk));
        if (count < 0 && errno == EINTR) continue;
        if (count < 0) {
            int error = errno;
            close(fd);
            free(text);
            throw_io_error(env, "read", error);
            return NULL;
        }
        if (count == 0) break;
        char *next = realloc(text, length + (size_t)count + 1);
        if (next == NULL) {
            close(fd);
            free(text);
            throw_io_error(env, "realloc", ENOMEM);
            return NULL;
        }
        text = next;
        memcpy(text + length, chunk, (size_t)count);
        length += (size_t)count;
        text[length] = '\0';
    }
    close(fd);
    // /proc/self/status 的内容是 ASCII，可直接转换为 Java 字符串。
    jstring result = (*env)->NewStringUTF(env, text != NULL ? text : "");
    free(text);
    return result;
}
