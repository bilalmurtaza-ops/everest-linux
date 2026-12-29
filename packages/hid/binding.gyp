{
  "targets": [
    {
      "target_name": "hidraw_linux",
      "sources": [
        "native/hidraw_linux.c",
        "native/descriptor_parser.c"
      ],
      "include_dirs": [
        "native"
      ],
      "cflags": [
        "-std=c99",
        "-Wall",
        "-Wextra",
        "-Werror",
        "-pedantic",
        "-O2"
      ],
      "conditions": [
        ["OS!='linux'", {
          "sources": []
        }]
      ]
    }
  ]
}
