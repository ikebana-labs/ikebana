// Dedicated unfunded Testnet trial. Only fixed F1D8 commands, no object reads.
// No lifecycle change or retry after an interrupted write.
static uint8_t material[64];
static unsigned seq;
static const uint8_t initial[] = {
    0x20,17,0xc0,1,1,0xc4,1,140,0xc5,1,100,0xd0,3,0xe1,0xfc,7,0xd1,1,0
};
static const uint8_t enrolled[] = {
    0x20,23,0xc0,1,1,0xc4,1,140,0xc5,1,64,0xd0,3,0xe1,0xfc,7,
    0xd1,1,0xff,0xd3,1,0,0xe8,1,0x21
};
static const uint8_t metadata[] = {1,1,0,2,0xf1,0xd8};
static const uint8_t *reply = rng_work.frame+8;
#define WALLET_LABEL "wedgie bonsai testnet wallet seed v1"

static unsigned exchange(const uint8_t *cmd, size_t n, unsigned low, unsigned high) {
    uint8_t tx[79]={0x80,(seq<<2)|((seq+3)&3),0,n+1,0};
    if (n>72 || cancelled()) offline_stop();
    memcpy(tx+5,cmd,n);
    uint16_t crc=0;
    for (size_t i=1;i<n+5;i++) {
        crc ^= tx[i];
        for (int j=0;j<8;j++) crc=(crc>>1)^((crc&1)?0x8408:0);
    }
    tx[n+5]=crc>>8;
    tx[n+6]=crc;
    rng_write(tx,n+7);
    wipe(tx,sizeof tx);
    unsigned size=rng_response(seq,low,high);
    seq=(seq+1)&3;
    return size;
}

static void open_slot(void) {
    rng_open();
    seq=1;
}

static void zero_check(void) {
    static const uint8_t hash[] = {0x30,0xe2,0,9,0x11,0,6,0xf1,0xd8,0,0,0,100};
    static const uint8_t zeros[32] =
        "\xcd\x00\xe2\x92\xc5\x97\x0d\x3c\x5e\x2f\x0f\xfa\x51\x71\xe5\x55"
        "\xbc\x46\xbf\xc4\xfa\xdd\xfb\x4a\x41\x8b\x68\x40\xb8\x6e\x79\xa3";
    exchange(metadata,sizeof metadata,19,19);
    if (memcmp(reply,initial,19)) offline_stop();
    exchange(hash,sizeof hash,35,35);
    if (reply[1] || reply[2]!=32 || memcmp(reply+3,zeros,32)) offline_stop();
}

static void slot_seed(void) {
    static const uint8_t prf[] =
        "\x34\x01\x00\x34\x01\x00\x02\xf1\xd8\x03\x00\x02\x00\x20"
        "\x02\x00\x24" WALLET_LABEL "\x07\x00\x00";
    exchange(metadata,sizeof metadata,25,25);
    if (memcmp(reply,enrolled,25)) offline_stop();
    exchange(prf,sizeof prf-1,32,32);
    memcpy(w.seed,reply,32);
    exchange(prf,sizeof prf-1,32,32);
    if (memcmp(w.seed,reply,32)) offline_stop();
    rng_clear();
}

// Compute the first TLS PRF block for the backup before any persistent change.
// After storage, independently require the chip's PRF to yield the same address.
static void preview(void) {
    static const uint8_t random32[]={12,0,0,2,0,32};
    uint8_t input[32+sizeof WALLET_LABEL-1];
    zero_check();
    for (unsigned k=0;k<3;k++) {
        exchange(random32,sizeof random32,32,32);
        unsigned varied=0;
        for (unsigned i=1;i<32;i++) varied |= reply[0]^reply[i];
        if (!varied || (k && !memcmp(material,reply,32)) ||
            (k==2 && !memcmp(material+32,reply,32))) offline_stop();
        if (k<2) memcpy(material+32*k,reply,32);
    }
    memcpy(w.digest+4,reply,28);
    set_id=((reply[28]<<8)|reply[29])&0x7fff;
    rng_clear();
    memcpy(input+32,WALLET_LABEL,sizeof input-32);
    mbedtls_sha256_init(&w.hash);
    if (!mac(material,64,input+32,sizeof input-32,input) ||
        !mac(material,64,input,sizeof input,w.seed)) offline_stop();
    mbedtls_sha256_free(&w.hash);
    wipe(input,sizeof input);
}

static void store_once(void) {
    static const uint8_t protect[]={2,1,0,9,0xf1,0xd8,0,0,0x20,3,0xd1,1,0xff};
    static const uint8_t policy[]={2,1,0,12,0xf1,0xd8,0,0,0x20,6,0xe8,1,0x21,0xd3,1,0};
    uint8_t write64[72]={2,0x40,0,68,0xf1,0xd8,0,0};
    // Reopen from a fresh link after the human review interval.
    i2c_init(i2c0,400000);
    for (unsigned pin=4;pin<=5;pin++) {
        gpio_set_function(pin,GPIO_FUNC_I2C);
        gpio_pull_up(pin);
    }
    const uint8_t reset[]={0x88,0,0};
    rng_write(reset,sizeof reset);
    sleep_ms(30);
    open_slot();
    zero_check();
    exchange(protect,sizeof protect,0,0);
    exchange(metadata,sizeof metadata,19,19);
    if (memcmp(reply,initial,18) || reply[18]!=0xff) offline_stop();
    memcpy(write64+8,material,64);
    wipe(material,sizeof material);
    exchange(write64,sizeof write64,0,0);
    wipe(write64,sizeof write64);
    exchange(policy,sizeof policy,0,0);
    slot_seed();
    derive(w.seed,candidate);
    if (memcmp(original,candidate,95)) offline_stop();
}

static void confirm_storage(void) {
    label(12,"COMPARE ALL FOUR LINES",1);
    for (unsigned i=0;i<4;i++) {
        char line[25]={0};
        memcpy(line,original+24*i,i==3?23:24);
        label(43+18*i,line,1);
    }
    label(128,"Mac matched all pairs?",1);
    label(150,"Write slot 8 / no lock",1);
    label(175,"Hold A 3s to store",1);
    label(201,"Y cancel / never fund",1);
    paint();
    if (next_key()!='A') offline_stop();
    uint64_t start=time_us_64();
    while (time_us_64()-start<3000000ull) {
        if (gpio_get(15) || !gpio_get(17) || !gpio_get(19) || cancelled() ||
            !gpio_get(2) || !gpio_get(20) || !gpio_get(18) || !gpio_get(16) ||
            !gpio_get(3)) offline_stop();
        sleep_ms(5);
    }
    progress("Saving...");
    store_once();
}
