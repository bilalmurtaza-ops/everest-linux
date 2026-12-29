/**
 * Independent C99 N-API Linux hidraw binding for Mountain Everest keyboards.
 *
 * Uses kernel `/dev/hidrawN` ioctls (`HIDIOCSFEATURE`, `HIDIOCGFEATURE`,
 * `HIDIOCGRDESCSIZE`, `HIDIOCGRDESC`) so normal typing on boot keyboard
 * interfaces (`MI_00` / UsagePage 0x01) is never detached or interrupted.
 */

#ifdef __linux__
#define _POSIX_C_SOURCE 200809L
#define _DEFAULT_SOURCE

#include "descriptor_parser.h"

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <linux/hidraw.h>
#include <node_api.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

typedef struct {
    int fd;
} hidraw_handle_t;

static void throw_errno_error(napi_env env, const char *prefix, int err) {
    char buf[256];
    snprintf(buf, sizeof(buf), "%s: %s (errno=%d)", prefix, strerror(err), err);
    napi_throw_error(env, NULL, buf);
}

static void handle_finalizer(napi_env env, void *data, void *hint) {
    hidraw_handle_t *h = (hidraw_handle_t *)data;
    (void)env;
    (void)hint;
    if (h != NULL) {
        if (h->fd >= 0) {
            close(h->fd);
            h->fd = -1;
        }
        free(h);
    }
}

static int read_sysfs_line(const char *path, char *out, size_t out_len) {
    FILE *fp = fopen(path, "r");
    size_t len;
    if (fp == NULL) {
        return -1;
    }
    if (fgets(out, (int)out_len, fp) == NULL) {
        fclose(fp);
        return -1;
    }
    fclose(fp);
    len = strlen(out);
    while (len > 0U && (out[len - 1U] == '\n' || out[len - 1U] == '\r')) {
        out[--len] = '\0';
    }
    return 0;
}

static void probe_descriptor(const char *dev_path, everest_hid_usage_t *usage_out) {
    int fd;
    int desc_size = 0;
    struct hidraw_report_descriptor rdesc;

    usage_out->usage_page = 0U;
    usage_out->usage = 0U;
    usage_out->found = 0;

    fd = open(dev_path, O_RDONLY | O_CLOEXEC | O_NONBLOCK);
    if (fd < 0) {
        return;
    }
    if (ioctl(fd, HIDIOCGRDESCSIZE, &desc_size) < 0 || desc_size <= 0 || desc_size > HID_MAX_DESCRIPTOR_SIZE) {
        close(fd);
        return;
    }
    memset(&rdesc, 0, sizeof(rdesc));
    rdesc.size = (unsigned int)desc_size;
    if (ioctl(fd, HIDIOCGRDESC, &rdesc) >= 0) {
        (void)everest_parse_hid_usage(rdesc.value, (size_t)rdesc.size, usage_out);
    }
    close(fd);
}

static napi_value set_u32_prop(napi_env env, napi_value obj, const char *key, uint32_t value) {
    napi_value v;
    napi_create_uint32(env, value, &v);
    napi_set_named_property(env, obj, key, v);
    return obj;
}

static void set_str_prop(napi_env env, napi_value obj, const char *key, const char *value) {
    napi_value v;
    napi_create_string_utf8(env, value, NAPI_AUTO_LENGTH, &v);
    napi_set_named_property(env, obj, key, v);
}

static napi_value fn_enumerate(napi_env env, napi_callback_info info) {
    DIR *dir;
    struct dirent *ent;
    napi_value result;
    uint32_t index = 0U;
    (void)info;

    napi_create_array(env, &result);
    dir = opendir("/sys/class/hidraw");
    if (dir == NULL) {
        return result;
    }

    while ((ent = readdir(dir)) != NULL) {
        char sys_path[PATH_MAX];
        char uevent_path[PATH_MAX];
        char dev_path[300];
        char line[512];
        char iface_str[32];
        char serial[512];
        char product[512];
        FILE *uevent;
        unsigned int vid = 0U;
        unsigned int pid = 0U;
        int iface_num = -1;
        int n;
        everest_hid_usage_t usage;
        napi_value item;

        if (strncmp(ent->d_name, "hidraw", 6U) != 0) {
            continue;
        }

        n = snprintf(uevent_path, sizeof(uevent_path), "/sys/class/hidraw/%s/device/uevent", ent->d_name);
        if (n < 0 || (size_t)n >= sizeof(uevent_path)) {
            continue;
        }
        uevent = fopen(uevent_path, "r");
        if (uevent == NULL) {
            continue;
        }
        serial[0] = '\0';
        product[0] = '\0';
        while (fgets(line, sizeof(line), uevent) != NULL) {
            if (strncmp(line, "HID_ID=", 7U) == 0) {
                unsigned int bus = 0U;
                (void)sscanf(line + 7U, "%x:%x:%x", &bus, &vid, &pid);
            } else if (strncmp(line, "HID_UNIQ=", 9U) == 0) {
                snprintf(serial, sizeof(serial), "%s", line + 9U);
                size_t sl = strlen(serial);
                while (sl > 0U && (serial[sl - 1U] == '\n' || serial[sl - 1U] == '\r')) {
                    serial[--sl] = '\0';
                }
            } else if (strncmp(line, "HID_NAME=", 9U) == 0) {
                snprintf(product, sizeof(product), "%s", line + 9U);
                size_t pl = strlen(product);
                while (pl > 0U && (product[pl - 1U] == '\n' || product[pl - 1U] == '\r')) {
                    product[--pl] = '\0';
                }
            }
        }
        fclose(uevent);

        if (vid != 0x3282U) {
            continue;
        }

        n = snprintf(sys_path, sizeof(sys_path), "/sys/class/hidraw/%s/device/../../bInterfaceNumber", ent->d_name);
        if (n < 0 || (size_t)n >= sizeof(sys_path)) {
            continue;
        }
        if (read_sysfs_line(sys_path, iface_str, sizeof(iface_str)) == 0) {
            iface_num = (int)strtol(iface_str, NULL, 16);
        }

        n = snprintf(dev_path, sizeof(dev_path), "/dev/%s", ent->d_name);
        if (n < 0 || (size_t)n >= sizeof(dev_path)) {
            continue;
        }
        probe_descriptor(dev_path, &usage);

        napi_create_object(env, &item);
        set_str_prop(env, item, "path", dev_path);
        set_u32_prop(env, item, "vid", vid);
        set_u32_prop(env, item, "pid", pid);
        set_u32_prop(env, item, "interfaceNumber", (uint32_t)(iface_num >= 0 ? iface_num : 0));
        set_u32_prop(env, item, "usagePage", usage.usage_page);
        set_u32_prop(env, item, "usage", usage.usage);
        set_str_prop(env, item, "serial", serial);
        set_str_prop(env, item, "product", product);
        napi_set_element(env, result, index++, item);
    }

    closedir(dir);
    return result;
}

static napi_value fn_open(napi_env env, napi_callback_info info) {
    size_t argc = 1U;
    napi_value argv[1];
    char path[256];
    size_t path_len = 0U;
    int fd;
    hidraw_handle_t *handle;
    napi_value ext;

    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (argc < 1U) {
        napi_throw_type_error(env, NULL, "open(path) requires a device path string");
        return NULL;
    }
    napi_get_value_string_utf8(env, argv[0], path, sizeof(path), &path_len);

    if (strncmp(path, "/dev/hidraw", 11U) != 0) {
        napi_throw_error(env, NULL, "Refusing to open non-hidraw device path");
        return NULL;
    }

    fd = open(path, O_RDWR | O_CLOEXEC);
    if (fd < 0) {
        throw_errno_error(env, "Failed to open hidraw device", errno);
        return NULL;
    }

    handle = (hidraw_handle_t *)malloc(sizeof(hidraw_handle_t));
    if (handle == NULL) {
        close(fd);
        napi_throw_error(env, NULL, "Out of memory allocating hidraw handle");
        return NULL;
    }
    handle->fd = fd;

    napi_create_external(env, handle, handle_finalizer, NULL, &ext);
    return ext;
}

static hidraw_handle_t *unwrap_handle(napi_env env, napi_value val) {
    void *ptr = NULL;
    if (napi_get_value_external(env, val, &ptr) != napi_ok || ptr == NULL) {
        napi_throw_type_error(env, NULL, "Invalid hidraw handle");
        return NULL;
    }
    return (hidraw_handle_t *)ptr;
}

static napi_value fn_close(napi_env env, napi_callback_info info) {
    size_t argc = 1U;
    napi_value argv[1];
    hidraw_handle_t *h;
    napi_value undef;

    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (argc >= 1U) {
        h = unwrap_handle(env, argv[0]);
        if (h != NULL && h->fd >= 0) {
            close(h->fd);
            h->fd = -1;
        }
    }
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value fn_send_feature(napi_env env, napi_callback_info info) {
    size_t argc = 2U;
    napi_value argv[2];
    hidraw_handle_t *h;
    void *data = NULL;
    size_t len = 0U;
    int rc;
    napi_value out;

    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (argc < 2U) {
        napi_throw_type_error(env, NULL, "sendFeatureReport(handle, data) requires 2 arguments");
        return NULL;
    }
    h = unwrap_handle(env, argv[0]);
    if (h == NULL || h->fd < 0) {
        napi_throw_error(env, NULL, "hidraw device handle is closed");
        return NULL;
    }
    napi_get_typedarray_info(env, argv[1], NULL, &len, &data, NULL, NULL);
    if (data == NULL || len == 0U || len > 512U) {
        napi_throw_range_error(env, NULL, "Invalid feature report buffer length");
        return NULL;
    }

    do {
        rc = ioctl(h->fd, HIDIOCSFEATURE(len), data);
    } while (rc < 0 && errno == EINTR);

    if (rc < 0) {
        throw_errno_error(env, "HIDIOCSFEATURE failed", errno);
        return NULL;
    }

    napi_create_int32(env, rc, &out);
    return out;
}

static napi_value fn_get_feature(napi_env env, napi_callback_info info) {
    size_t argc = 3U;
    napi_value argv[3];
    hidraw_handle_t *h;
    uint32_t report_id = 0U;
    uint32_t length = 65U;
    uint8_t *buf = NULL;
    int rc;
    napi_value ab;
    napi_value view;

    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (argc < 3U) {
        napi_throw_type_error(env, NULL, "getFeatureReport(handle, reportId, length) requires 3 arguments");
        return NULL;
    }
    h = unwrap_handle(env, argv[0]);
    if (h == NULL || h->fd < 0) {
        napi_throw_error(env, NULL, "hidraw device handle is closed");
        return NULL;
    }
    napi_get_value_uint32(env, argv[1], &report_id);
    napi_get_value_uint32(env, argv[2], &length);
    if (length == 0U || length > 512U) {
        napi_throw_range_error(env, NULL, "Invalid getFeatureReport length");
        return NULL;
    }

    void *raw_buf = NULL;
    if (napi_create_arraybuffer(env, length, &raw_buf, &ab) != napi_ok || raw_buf == NULL) {
        napi_throw_error(env, NULL, "Failed to allocate feature report buffer");
        return NULL;
    }
    buf = (uint8_t *)raw_buf;
    memset(buf, 0, length);
    buf[0] = (uint8_t)(report_id & 0xFFU);

    do {
        rc = ioctl(h->fd, HIDIOCGFEATURE(length), buf);
    } while (rc < 0 && errno == EINTR);

    if (rc < 0) {
        throw_errno_error(env, "HIDIOCGFEATURE failed", errno);
        return NULL;
    }

    napi_create_typedarray(env, napi_uint8_array, length, ab, 0U, &view);
    return view;
}

static napi_value fn_write_output(napi_env env, napi_callback_info info) {
    size_t argc = 2U;
    napi_value argv[2];
    hidraw_handle_t *h;
    void *data = NULL;
    size_t len = 0U;
    ssize_t written;
    napi_value out;

    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (argc < 2U) {
        napi_throw_type_error(env, NULL, "writeOutputReport(handle, data) requires 2 arguments");
        return NULL;
    }
    h = unwrap_handle(env, argv[0]);
    if (h == NULL || h->fd < 0) {
        napi_throw_error(env, NULL, "hidraw device handle is closed");
        return NULL;
    }
    napi_get_typedarray_info(env, argv[1], NULL, &len, &data, NULL, NULL);
    if (data == NULL || len == 0U || len > 512U) {
        napi_throw_range_error(env, NULL, "Invalid output report buffer length");
        return NULL;
    }

    do {
        written = write(h->fd, data, len);
    } while (written < 0 && errno == EINTR);

    if (written < 0) {
        throw_errno_error(env, "hidraw write failed", errno);
        return NULL;
    }

    napi_create_int32(env, (int32_t)written, &out);
    return out;
}

static napi_value init_addon(napi_env env, napi_value exports) {
    napi_property_descriptor descs[] = {
        { "enumerateDevices", NULL, fn_enumerate, NULL, NULL, NULL, napi_default, NULL },
        { "openDevice", NULL, fn_open, NULL, NULL, NULL, napi_default, NULL },
        { "closeDevice", NULL, fn_close, NULL, NULL, NULL, napi_default, NULL },
        { "sendFeatureReport", NULL, fn_send_feature, NULL, NULL, NULL, napi_default, NULL },
        { "getFeatureReport", NULL, fn_get_feature, NULL, NULL, NULL, napi_default, NULL },
        { "writeOutputReport", NULL, fn_write_output, NULL, NULL, NULL, napi_default, NULL },
    };
    napi_define_properties(env, exports, sizeof(descs) / sizeof(descs[0]), descs);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, init_addon)
#endif /* __linux__ */
