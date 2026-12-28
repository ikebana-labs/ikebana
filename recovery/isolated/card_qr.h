// One 33-word disposable card per QR symbol, version 3-L, alphanumeric,
// mask 0. The 71 characters are IKT1: and two base32 digits per index.
#include <stdint.h>
#include <string.h>

typedef struct {
    uint8_t code[70], grid[29][29];
    unsigned offset;
} qr_card;

static void qr_bits(qr_card *q, unsigned value, unsigned count) {
    while (count--) {
        unsigned n = q->offset++;
        q->code[n/8] |= ((value >> count) & 1u) << (7-n%8);
    }
}

static unsigned qr_digit(const uint16_t *card, unsigned i) {
    // Alphanumeric mode values for I, K, T, 1 and colon.
    static const uint8_t header[] = {18,20,29,1,44};
    if (i < 5) return header[i];
    unsigned digit = (card[(i-5)/2] >> ((i&1) ? 5 : 0)) & 31;
    return digit < 26 ? digit+10 : digit-24;
}

static void qr_card_encode(qr_card *q, const uint16_t card[33]) {
    memset(q,0,sizeof *q);
    qr_bits(q,2,4);
    qr_bits(q,71,9);
    for (unsigned i=0; i<70; i+=2)
        qr_bits(q,45*qr_digit(card,i)+qr_digit(card,i+1),11);
    qr_bits(q,qr_digit(card,70),6);
    // 404 data bits followed by four zero terminator bits.
    for (unsigned i=51; i<55; ++i) q->code[i]=(i&1)?236:17;
    static const uint8_t gen[15]={29,196,111,163,112,74,10,105,105,139,132,151,32,134,26};
    uint8_t *ecc = q->code+55;
    for (unsigned i=0; i<55; ++i) {
        unsigned lead=q->code[i]^ecc[0];
        for (unsigned j=0; j<15; ++j) {
            unsigned v=0;
            for (int bit=7; bit>=0; --bit) {
                v=(v<<1)^((v>>7)*285);
                if ((gen[j]>>bit)&1) v^=lead;
            }
            ecc[j]=v^(j<14 ? ecc[j+1] : 0);
        }
    }
    // Bit 1 reserves a module. Bit 0 is the displayed color.
    uint8_t (*g)[29]=q->grid;
    for (int i=0;i<29;i++) g[6][i]=g[i][6]=3-(i&1);
    for (int n=0;n<4;n++) {
        int cx=(n&1)?(n==3?22:25):3, cy=(n&2)?(n==3?22:25):3;
        int r=n==3?2:4;
        for (int y=-r;y<=r;y++) for(int x=-r;x<=r;x++) {
            if ((unsigned)(cx+x)>=29 || (unsigned)(cy+y)>=29) continue;
            int dx=x<0?-x:x, dy=y<0?-y:y, d=dx>dy?dx:dy;
            g[cy+y][cx+x]=2+(n==3 ? d!=1 : d!=2 && d!=4);
        }
    }
    for (unsigned i=0;i<15;i++) {
        unsigned v=2+((0x77c4>>i)&1);
        if(i<8) g[i<6?i:i+1][8]=g[8][28-i]=v;
        else g[8][i==8?7:14-i]=g[14+i][8]=v;
    }
    g[21][8]=3;
    unsigned k=0;
    for (int right=28;right>0;right-=2) {
        if (right==6) --right;
        for (unsigned row=0;row<29;row++) for(int x=right;x>=right-1;--x) {
            unsigned y=((right+1)&2)?row:28-row;
            if (g[y][x]) continue;
            unsigned bit=k<560?(q->code[k/8]>>(7-k%8))&1:0;
            g[y][x]=bit^((x+y+1)&1);
            ++k;
        }
    }
}
