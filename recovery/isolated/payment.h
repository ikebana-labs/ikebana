// Public fixtures only. Input and signature are visible to the emulator in
// SRAM. No USB transport, Trust M access, private key input or flash storage.
#define PAIR_DRILL 1
#include <string.h>
static bool clear_checked(void *ptr, size_t size) {
    volatile uint8_t *p=ptr;
    for(size_t i=0;i<size;i++) p[i]=0;
    for(size_t i=0;i<size;i++) if(p[i]) return false;
    return true;
}
#include "arena.h"
#include "panel.h"
extern void offline_pass(void) __attribute__((noreturn));
void probe_failed(void) { offline_stop(); }
extern bool payment_run(const uint8_t *,size_t,uint32_t,uint8_t *);
static uint8_t pool[36 * 1024] __attribute__((aligned(8)));
#define PAYMENT_STACK_BYTES 12288
#define STACK_TEXT_(n) #n
#define STACK_TEXT(n) STACK_TEXT_(n)
uint8_t payment_stack[PAYMENT_STACK_BYTES] __attribute__((aligned(8),used));
volatile uint8_t payment_frame[384];
volatile uint32_t payment_len, payment_case;
uint8_t payment_sig[7812];

__attribute__((noinline,used)) void payment_phase(unsigned n) {
    __asm volatile(""::"r"(n):"memory");
}

static void number(int y, const char *name, uint32_t v) {
    char line[30]={0};
    unsigned n=strlen(name), start=n;
    memcpy(line,name,n);
    do { line[n++]='0'+v%10; v/=10; } while(v);
    for(unsigned i=start,j=n-1;i<j;i++,j--) {
        char c=line[i];line[i]=line[j];line[j]=c;
    }
    label(y,line,1);
}

bool payment_approve(const uint8_t *addr, unsigned amount, unsigned fee, unsigned change, unsigned expiry) {
    label(16,"TESTNET / PUBLIC TEST",1);
    label(51,"Recipient",2);
    for (unsigned i=0;i<4;i++) {
        char line[25]={0};
        memcpy(line,addr+24*i,i==3?23:24);
        label(91+i*21,line,1);
    }
    label(202,"A next   Y cancel",1);
    paint();
    gpio_put(13,true);
    payment_phase(2);
    if(next_key()!='A') return false;
    label(16,"TESTNET / ZATOSHIS",1);
    number(49,"Input ",100000);
    number(74,"Send ",amount);
    number(99,"Fee ",fee);
    number(124,"Change ",change);
    number(149,"Expiry ",expiry);
    label(202,"A sign   Y cancel",1);
    paint();
    payment_phase(3);
    if(next_key()!='A') return false;
    label(95,"Signing",2);
    label(168,"Y cancel",1);
    paint();
    payment_phase(4);
    return true;
}

__attribute__((noreturn,used)) void payment_main(void) {
    gpio_set_irq_enabled(21,GPIO_IRQ_EDGE_FALL,true);
    if(!gpio_get(21)) offline_stop();
    bonsai_arena_init(pool,sizeof pool,NULL,0);
    uint32_t n=payment_len,c=payment_case;
    payment_phase(1);
    if(!payment_run((const uint8_t*)payment_frame,n,c,payment_sig) ||
       n!=payment_len || c!=payment_case || bonsai_live_bytes) offline_stop();
    payment_phase(8);
    label(60,"Verified",2);
    label(115,"Testnet / offline only",1);
    label(145,"7812 signature bytes",1);
    paint();
    offline_pass();
}

// Keep the native stack separate from the VM. Neither terminal path returns.
__attribute__((naked,noreturn)) static void payment_enter(void) {
    __asm volatile("ldr r0, =payment_stack + " STACK_TEXT(PAYMENT_STACK_BYTES) "\nmov sp,r0\nb payment_main\n");
}
