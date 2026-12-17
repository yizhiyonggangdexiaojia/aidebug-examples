// module.js 内嵌的 24 字节 AArch64 原语；顺序和偏移须与脚本一致。
.text
.p2align 2
.global pif_release_fence
.type pif_release_fence, %function
pif_release_fence:
    dmb ish
    ret
.size pif_release_fence, .-pif_release_fence

.global pif_store_relaxed
.type pif_store_relaxed, %function
pif_store_relaxed:
    str w1, [x0]
    ret
.size pif_store_relaxed, .-pif_store_relaxed

.global pif_load_relaxed
.type pif_load_relaxed, %function
pif_load_relaxed:
    ldr w0, [x0]
    ret
.size pif_load_relaxed, .-pif_load_relaxed
