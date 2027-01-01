// Public fixtures only. The separate PAYMENT_LINK build uses CDC.
// Neither variant has Trust M access, private key input or flash storage.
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
#include "payment_frames.h"
extern void offline_pass(void) __attribute__((noreturn));
void probe_failed(void) { offline_stop(); }
extern bool payment_run(const uint8_t *,size_t,uint32_t,uint8_t *);
static uint8_t pool[36 * 1024] __attribute__((aligned(8)));
#ifdef PAYMENT_DYNAMIC
#define PAYMENT_STACK_BYTES 24576
extern volatile uint8_t simulation_intent[274];
#define FRAME_LIMIT 1280
#else
#define PAYMENT_STACK_BYTES 12288
#define FRAME_LIMIT 384
#endif
#define STACK_TEXT_(n) #n
#define STACK_TEXT(n) STACK_TEXT_(n)
uint8_t payment_stack[PAYMENT_STACK_BYTES] __attribute__((aligned(8),used));
volatile uint8_t payment_frame[FRAME_LIMIT];
volatile uint32_t payment_len, payment_case;
uint8_t payment_sig[7812];

#ifdef PAYMENT_LINK
#include "payment_link.h"
#endif

static volatile uint32_t phase_us[9];
__attribute__((noinline,used)) void payment_phase(unsigned n) {
    phase_us[n] = time_us_32();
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
#ifdef PAYMENT_LINK
    link_idle();
#endif
    label(16,"TESTNET / ZATOSHIS",1);
    number(49,"Input ",amount+fee+change);
    number(74,"Send ",amount);
    number(99,"Fee ",fee);
    number(124,"Change ",change);
    number(149,"Expiry ",expiry);
#ifdef PAYMENT_DYNAMIC
#ifdef PAYMENT_LABEL
    label(174,"Ikebana | Wedgie Emulator",1);
#else
    if(simulation_intent[112]) {
        char part[]="Input 1 of 2";
        part[6]+=simulation_intent[113];
        part[11]+=simulation_intent[112]-2;
        label(174,part,1);
    }
#endif
#endif
    label(202,"A sign   Y cancel",1);
    paint();
    payment_phase(3);
    if(next_key()!='A') return false;
#ifdef PAYMENT_LINK
    link_idle();
#endif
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
    label(35,"Public test",2);
    label(95,"A  No change",1);
    label(120,"B  With change",1);
    label(175,"Y  Cancel",1);
    paint();
    gpio_put(13,true);
    char choice=next_key();
    if(choice!='A' && choice!='B') offline_stop();
    _Static_assert(sizeof fixture0<=sizeof payment_frame &&
                   sizeof fixture1<=sizeof payment_frame,"fixture too large");
    payment_case=choice=='B';

    const uint8_t *frame=payment_case ? fixture1 : fixture0;
    unsigned length=payment_case ? sizeof fixture1 : sizeof fixture0;
#ifdef PAYMENT_LINK
    link_receive(frame,length);
#else
    payment_len=length;
    for(unsigned i=0;i<length;i++) payment_frame[i]=frame[i];
#endif
    payment_phase(1);
    uint32_t n=payment_len,c=payment_case;
    if(!payment_run((const uint8_t*)payment_frame,n,c,payment_sig) ||
       n!=payment_len || c!=payment_case || bonsai_live_bytes) offline_stop();
    payment_phase(8);
#ifdef PAYMENT_LINK
    link_send(c);
#endif
    label(15,"Verified",2);
    label(50,c ? "B / With change" : "A / No change",1);
    // Unsigned subtraction handles timer wrap within this bounded session.
    number(80,"Key us ",phase_us[6]-phase_us[5]);
    number(105,"Sign us ",phase_us[7]-phase_us[6]);
    number(130,"Verify us ",phase_us[8]-phase_us[7]);
    number(155,"Total us ",phase_us[8]-phase_us[5]);
    label(202,"Offline / public test",1);
    paint();
    offline_pass();
}

// Keep the native stack separate from the VM. Neither terminal path returns.
__attribute__((naked,noreturn)) static void payment_enter(void) {
    __asm volatile("ldr r0, =payment_stack + " STACK_TEXT(PAYMENT_STACK_BYTES) "\nmov sp,r0\nldr r0, =payment_main\nbx r0\n");
}
