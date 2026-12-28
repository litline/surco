//! What WebKit has in Linux, but switched off

use std::ffi::CStr;

use webkit2gtk::glib::translate::ToGlibPtr;
use webkit2gtk::{WebView, WebViewExt};
use webkit2gtk_sys as ffi;

/// The private files of a page, where the downloaded songs are. Without them, the page says that it can not keep music
const FILES: [&CStr; 5] = [
    c"FileSystem",
    c"FileSystemWritableStream",
    c"AccessHandle",
    c"StorageAPI",
    c"StorageAPIEstimate",
];

pub fn keep_files(view: &WebView) {
    let Some(settings) = view.settings() else { return };

    // SAFETY: the list is ours until `unref`, and what it has inside lives as much as it. The crate has no safe way
    unsafe {
        let features = ffi::webkit_settings_get_all_features();

        for index in 0..ffi::webkit_feature_list_get_length(features) {
            let feature = ffi::webkit_feature_list_get(features, index);

            if FILES.contains(&CStr::from_ptr(ffi::webkit_feature_get_identifier(feature))) {
                ffi::webkit_settings_set_feature_enabled(settings.to_glib_none().0, feature, 1);
            }
        }

        ffi::webkit_feature_list_unref(features);
    }
}
