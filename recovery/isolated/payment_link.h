// One USB CDC exchange per boot. Only the two pinned public PCZTs are allowed.
#include "tusb.h"

static const tusb_desc_device_t link_device = {
    .bLength=sizeof(tusb_desc_device_t), .bDescriptorType=TUSB_DESC_DEVICE,
    .bcdUSB=0x0200, .bDeviceClass=TUSB_CLASS_MISC, .bDeviceSubClass=MISC_SUBCLASS_COMMON,
    .bDeviceProtocol=MISC_PROTOCOL_IAD, .bMaxPacketSize0=64,
    // TinyUSB CDC example IDs for a local lab trial only.
    .idVendor=0xcafe, .idProduct=0x4001, .bcdDevice=0x0100,
    .iManufacturer=1, .iProduct=2, .iSerialNumber=3, .bNumConfigurations=1
};
uint8_t const *tud_descriptor_device_cb(void) { return (uint8_t const *)&link_device; }
uint8_t const *tud_descriptor_configuration_cb(uint8_t index) {
    static const uint8_t config[] = {
        TUD_CONFIG_DESCRIPTOR(1,2,0,TUD_CONFIG_DESC_LEN+TUD_CDC_DESC_LEN,0,250),
        TUD_CDC_DESCRIPTOR(0,0,0x81,8,0x02,0x82,64)
    };
    return index ? NULL : config;
}
uint16_t const *tud_descriptor_string_cb(uint8_t index,uint16_t lang) {
    static const char *const strings[]={"","Ikebana","Ikebana Public Test","IKTEST01"};
    static uint16_t descriptor[32];
    if(index>=sizeof strings/sizeof strings[0]) return NULL;
    if(index==0) {
        descriptor[0]=(TUSB_DESC_STRING<<8)|4;
        descriptor[1]=0x0409;
    } else {
        if(lang!=0x0409 && lang!=0) return NULL;
        size_t n=strlen(strings[index]);
        if(n>=sizeof descriptor/sizeof descriptor[0]) return NULL;
        descriptor[0]=(TUSB_DESC_STRING<<8)|(2*n+2);
        for(size_t i=0;i<n;i++) descriptor[i+1]=(uint8_t)strings[index][i];
    }
    return descriptor;
}

// Four-byte message tag, 16-byte correlation ID, case and little-endian length.
static uint8_t header[23];
static uint32_t link_crc(uint32_t crc,const uint8_t *p,size_t n) {
    while(n--) {
        crc ^= *p++;
        for(unsigned i=0;i<8;i++) crc=(crc>>1)^((crc&1)?0xedb88320u:0);
    }
    return crc;
}

static void link_poll(uint64_t start) {
    tud_task_ext(0,false);
    if(!tud_cdc_connected() || !gpio_get(21) || time_us_64()-start>15000000) offline_stop();
}
// Process pending control events at both approval boundaries. The host
// cannot provide more data during review or replace a queued request.
static void link_idle(void) {
    // Service pending OUT transfers even if the first poll only arms
    // the endpoint. Check again before releasing any response bytes.
    uint64_t start=time_us_64();
    do {
        link_poll(start);
        if(tud_cdc_available()) offline_stop();
    } while(time_us_64()-start<5000);
}
static void link_read(uint64_t start,uint8_t *p,size_t n) {
    while(n) {
        link_poll(start);
        size_t count=tud_cdc_read(p,n);
        p+=count;
        n-=count;
    }
}
static void link_receive(const uint8_t *expected,unsigned length) {
    label(85,"USB test",2);
    label(130,"Waiting for PCZT",1);
    paint();
    uint64_t start=time_us_64();
    if(!tusb_init()) offline_stop();
    while(!tud_cdc_connected()) {
        tud_task_ext(0,false);
        if(time_us_64()-start>90000000) offline_stop();
    }
    start=time_us_64();
    link_read(start,header,sizeof header);
#ifdef PAYMENT_DYNAMIC
    (void)expected;
    length=header[21] | (header[22]<<8);
    if(!length || length>sizeof payment_frame) offline_stop();
#endif
    if(memcmp(header,"IKP1",4) || header[20]!=payment_case ||
       (header[21] | (header[22]<<8))!=length) offline_stop();
    uint8_t request[sizeof payment_frame];
    link_read(start,request,length);
    uint32_t crc;
    link_read(start,(uint8_t*)&crc,sizeof crc);
    if(crc!=~link_crc(link_crc(~0u,header,sizeof header),request,length) ||
#ifndef PAYMENT_DYNAMIC
       memcmp(request,expected,length) ||
#endif
       tud_cdc_available()) offline_stop();
    payment_len=length;
    for(unsigned i=0;i<length;i++) payment_frame[i]=request[i];
}

static void link_write(uint64_t start,const uint8_t *p,size_t n) {
    while(n) {
        link_poll(start);
        if(tud_cdc_available()) offline_stop();
        size_t count=tud_cdc_write(p,n);
        p+=count;
        n-=count;
    }
}
static void link_send(uint32_t selected) {
    uint64_t start=time_us_64();
    if(header[20]!=selected) offline_stop();
    link_idle();
    memcpy(header,"IKS1",4);
    header[21]=sizeof payment_sig & 255;
    header[22]=sizeof payment_sig >> 8;
    uint32_t crc=~link_crc(link_crc(~0u,header,sizeof header),payment_sig,sizeof payment_sig);
    link_write(start,header,sizeof header);
    link_write(start,payment_sig,sizeof payment_sig);
    link_write(start,(const uint8_t*)&crc,sizeof crc);
    tud_cdc_write_flush();
    uint8_t ack[20];
    link_read(start,ack,sizeof ack);
    if(memcmp(ack,"IKA1",4) || memcmp(ack+4,header+4,16) || tud_cdc_available()) offline_stop();
    tud_disconnect();
}
