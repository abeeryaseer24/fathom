# Helpers written in assembly. Plumb has no multiply or divide instruction,
# so these do it the way you would on paper, in binary.
# __mul, __div, __mod and friends only change a0-a3.
    .text
__mul:                      # a0 = a0 * a1
    bgeu a0, a1, 1f_mul
    mv a2, a0
    mv a0, a1
    mv a1, a2
1f_mul:
    mv a2, a0
    li a0, 0
2f_mul:
    beqz a1, 4f_mul
    andi a3, a1, 1
    beqz a3, 3f_mul
    add a0, a0, a2
3f_mul:
    slli a2, a2, 1
    srli a1, a1, 1
    j 2f_mul
4f_mul:
    ret

__udivmod:                  # a0 / a1 -> a0 quotient, a1 remainder. Uses a2, a3.
    mv a2, a0               # a2 = what is left to divide
    li a0, 0
    beqz a1, udm_zero
    li a3, 1                # a3 = the quotient bit we are trying
udm_up:                     # line the divisor up with the number
    bgeu a1, a2, udm_down
    bltz a1, udm_down
    slli a1, a1, 1
    slli a3, a3, 1
    j udm_up
udm_down:
    bltu a2, a1, udm_skip
    sub a2, a2, a1
    or a0, a0, a3
udm_skip:
    srli a1, a1, 1
    srli a3, a3, 1
    bnez a3, udm_down
    mv a1, a2
    ret
udm_zero:                   # dividing by zero gives all ones, like RISC-V hardware would
    li a0, -1
    mv a1, a2
    ret

__udiv:
    j __udivmod
__umod:
    addi sp, sp, -16
    sw ra, 12(sp)
    call __udivmod
    mv a0, a1
    lw ra, 12(sp)
    addi sp, sp, 16
    ret
__div:                      # signed: divide the sizes, then fix the sign
    addi sp, sp, -16
    sw ra, 12(sp)
    xor a2, a0, a1
    sw a2, 8(sp)
    beqz a1, 3f_div
    bgez a0, 1f_div
    neg a0, a0
1f_div:
    bgez a1, 2f_div
    neg a1, a1
2f_div:
    call __udivmod
    lw a2, 8(sp)
    bgez a2, 4f_div
    neg a0, a0
    j 4f_div
3f_div:
    li a0, -1
4f_div:
    lw ra, 12(sp)
    addi sp, sp, 16
    ret
__mod:                      # signed: the remainder takes the sign of the first number
    addi sp, sp, -16
    sw ra, 12(sp)
    sw a0, 8(sp)
    bgez a0, 1f_mod
    neg a0, a0
1f_mod:
    bgez a1, 2f_mod
    neg a1, a1
2f_mod:
    call __udivmod
    mv a0, a1
    lw a2, 8(sp)
    bgez a2, 3f_mod
    neg a0, a0
3f_mod:
    lw ra, 12(sp)
    addi sp, sp, 16
    ret

fill_words:                 # fill_words(address, value, how many words)
    andi a3, a2, 7
    srli a2, a2, 3
    beqz a2, fw_tail
fw_eight:
    sw a1, 0(a0)
    sw a1, 4(a0)
    sw a1, 8(a0)
    sw a1, 12(a0)
    sw a1, 16(a0)
    sw a1, 20(a0)
    sw a1, 24(a0)
    sw a1, 28(a0)
    addi a0, a0, 32
    addi a2, a2, -1
    bnez a2, fw_eight
fw_tail:
    beqz a3, fw_done
    sw a1, 0(a0)
    addi a0, a0, 4
    addi a3, a3, -1
    j fw_tail
fw_done:
    ret

fill_bytes:                 # fill_bytes(address, colour, how many)
    andi a1, a1, 255        # copy the colour into all four bytes of a word
    slli a3, a1, 8
    or a1, a1, a3
    slli a3, a1, 16
    or a1, a1, a3
    li a3, 4
    bltu a2, a3, fb_few
    andi a3, a0, 1          # step to a word edge: one byte, then one half word
    beqz a3, fb_half
    sb a1, 0(a0)
    addi a0, a0, 1
    addi a2, a2, -1
fb_half:
    andi a3, a0, 2
    beqz a3, fb_words
    sh a1, 0(a0)
    addi a0, a0, 2
    addi a2, a2, -2
fb_words:
    addi a2, a2, -32
    bltz a2, fb_rest
fb_eight:                   # 32 bytes at a time
    sw a1, 0(a0)
    sw a1, 4(a0)
    sw a1, 8(a0)
    sw a1, 12(a0)
    sw a1, 16(a0)
    sw a1, 20(a0)
    sw a1, 24(a0)
    sw a1, 28(a0)
    addi a0, a0, 32
    addi a2, a2, -32
    bgez a2, fb_eight
fb_rest:                    # what is left is 0 to 31 bytes: one test per binary digit
    andi a3, a2, 16
    beqz a3, fb_8
    sw a1, 0(a0)
    sw a1, 4(a0)
    sw a1, 8(a0)
    sw a1, 12(a0)
    addi a0, a0, 16
fb_8:
    andi a3, a2, 8
    beqz a3, fb_4
    sw a1, 0(a0)
    sw a1, 4(a0)
    addi a0, a0, 8
fb_4:
    andi a3, a2, 4
    beqz a3, fb_2
    sw a1, 0(a0)
    addi a0, a0, 4
fb_2:
    andi a3, a2, 2
    beqz a3, fb_1
    sh a1, 0(a0)
    addi a0, a0, 2
fb_1:
    andi a3, a2, 1
    beqz a3, fb_done
    sb a1, 0(a0)
fb_done:
    ret
fb_few:                     # fewer than four: one by one
    blez a2, fb_done
    sb a1, 0(a0)
    addi a0, a0, 1
    addi a2, a2, -1
    j fb_few

    .align 2
__crash:                    # anything the processor refuses to do ends up here
    csrr a0, mcause
    addi a0, a0, 256        # exit codes from 256 up mean "stopped by the processor"
    li t0, 0x20000000
    sw a0, 28(t0)
    j halt
