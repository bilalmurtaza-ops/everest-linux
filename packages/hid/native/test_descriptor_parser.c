#include "descriptor_parser.h"
#include <stdio.h>
#include <stdlib.h>

static void assert_eq_u16(const char *name, uint16_t actual, uint16_t expected) {
    if (actual != expected) {
        fprintf(stderr, "FAIL %s: expected 0x%04x, got 0x%04x\n", name, expected, actual);
        exit(1);
    }
}

static void assert_eq_int(const char *name, int actual, int expected) {
    if (actual != expected) {
        fprintf(stderr, "FAIL %s: expected %d, got %d\n", name, expected, actual);
        exit(1);
    }
}

int main(void) {
    everest_hid_usage_t out;

    /* 1. Everest Core/Max vendor-defined HID report descriptor (UsagePage 0xFF00, Usage 0x0001) */
    const uint8_t vendor_desc[] = {
        0x06, 0x00, 0xFF, /* Usage Page (Vendor Defined 0xFF00) */
        0x09, 0x01,       /* Usage (0x01) */
        0xA1, 0x01,       /* Collection (Application) */
        0x15, 0x00,       /*   Logical Minimum (0) */
        0x26, 0xFF, 0x00, /*   Logical Maximum (255) */
        0xC0              /* End Collection */
    };
    assert_eq_int("vendor rc", everest_parse_hid_usage(vendor_desc, sizeof(vendor_desc), &out), 0);
    assert_eq_u16("vendor usage_page", out.usage_page, 0xFF00U);
    assert_eq_u16("vendor usage", out.usage, 0x0001U);
    assert_eq_int("vendor found", out.found, 1);

    /* 2. Standard boot keyboard descriptor (Generic Desktop 0x01, Keyboard 0x06) */
    const uint8_t kbd_desc[] = {
        0x05, 0x01, /* Usage Page (Generic Desktop) */
        0x09, 0x06, /* Usage (Keyboard) */
        0xA1, 0x01, /* Collection (Application) */
        0xC0
    };
    assert_eq_int("kbd rc", everest_parse_hid_usage(kbd_desc, sizeof(kbd_desc), &out), 0);
    assert_eq_u16("kbd usage_page", out.usage_page, 0x0001U);
    assert_eq_u16("kbd usage", out.usage, 0x0006U);

    /* 3. Long item skipped cleanly before Usage Page */
    const uint8_t long_item_desc[] = {
        0xFE, 0x02, 0xAA, 0x11, 0x22,
        0x06, 0x00, 0xFF,
        0x09, 0x01,
        0xA1, 0x01
    };
    assert_eq_int("long rc", everest_parse_hid_usage(long_item_desc, sizeof(long_item_desc), &out), 0);
    assert_eq_u16("long usage_page", out.usage_page, 0xFF00U);

    /* 4. Truncated / empty / NULL inputs never crash or read out of bounds */
    const uint8_t truncated[] = { 0x06, 0x00 };
    assert_eq_int("trunc rc", everest_parse_hid_usage(truncated, sizeof(truncated), &out), -1);
    assert_eq_int("empty rc", everest_parse_hid_usage(truncated, 0U, &out), -1);
    assert_eq_int("null desc rc", everest_parse_hid_usage(NULL, 4U, &out), -1);
    assert_eq_int("null out rc", everest_parse_hid_usage(vendor_desc, sizeof(vendor_desc), NULL), -1);

    printf("ALL C99 descriptor_parser tests passed.\n");
    return 0;
}
