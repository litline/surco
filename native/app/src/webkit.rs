//! What WebKit has in Linux, but switched off

use std::cell::RefCell;
use std::ffi::CStr;
use std::path::PathBuf;

use gtk::prelude::*;
use javascriptcore::ValueExt;
use tauri::DragDropEvent;
use webkit2gtk::glib::translate::ToGlibPtr;
use webkit2gtk::{FileChooserRequest, FileChooserRequestExt, WebView, WebViewExt};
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
    let Some(settings) = WebViewExt::settings(view) else {
        return;
    };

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

/// WebKit does not say whether the page wants a folder. The one that is choosing is the last one of the page
const WANTS_FOLDER: &str = "[...document.querySelectorAll('input[type=file]')].at(-1)?.webkitdirectory === true";

thread_local! {
    /// What has been left in the window, until the page asks for it. All of this happens in the thread of the window
    static LEFT: RefCell<Vec<PathBuf>> = const { RefCell::new(Vec::new()) };
}

/// What is dragged arrives to the page as a text, without its files. The page is told, and it asks for a folder as with
/// its button: it is given what was left, and nothing is opened
pub fn drag(view: &WebView, event: DragDropEvent) {
    let step = match event {
        DragDropEvent::Enter { .. } => "over",
        DragDropEvent::Leave => "out",
        DragDropEvent::Drop { paths, .. } => {
            LEFT.set(paths);
            "drop"
        }
        _ => return,
    };
    let script = format!("void dispatchEvent(new CustomEvent('appdrag', {{ detail: '{step}' }}))");

    // The page has already asked when this ends. If it did not want it, the next one that asks is not given this
    view.evaluate_javascript(&script, None, None, gtk::gio::Cancellable::NONE, move |_| {
        if step == "drop" {
            LEFT.take();
        }
    });
}

/// By itself, it only lets choose files, also when the page asks for a folder. When it is given one, it does know how to
/// go through it
pub fn choose_files(view: &WebView) {
    view.connect_run_file_chooser(|view, request| {
        let left = LEFT.take();

        if !left.is_empty() {
            give(request, &left);

            return true;
        }

        let parent = view.toplevel().and_downcast::<gtk::Window>();
        let request = request.clone();

        view.evaluate_javascript(WANTS_FOLDER, None, None, gtk::gio::Cancellable::NONE, move |wants| {
            choose(parent.as_ref(), request, wants.is_ok_and(|wants| wants.to_boolean()));
        });

        true
    });
}

fn choose(parent: Option<&gtk::Window>, request: FileChooserRequest, folder: bool) {
    let action = if folder {
        gtk::FileChooserAction::SelectFolder
    } else {
        gtk::FileChooserAction::Open
    };
    let dialog = gtk::FileChooserNative::new(Some("Surco"), parent, action, None, None);

    dialog.set_select_multiple(request.selects_multiple());

    if let Some(filter) = request.mime_types_filter().filter(|_| !folder) {
        dialog.set_filter(&filter);
    }

    // Nobody else keeps it while it is open
    let kept = RefCell::new(Some(dialog.clone()));

    dialog.connect_response(move |dialog, response| {
        if response == gtk::ResponseType::Accept {
            give(&request, &dialog.filenames());
        } else {
            request.cancel();
        }

        kept.take();
    });
    dialog.show();
}

fn give(request: &FileChooserRequest, paths: &[PathBuf]) {
    let paths: Vec<&str> = paths.iter().filter_map(|path| path.to_str()).collect();

    if paths.is_empty() {
        request.cancel();
    } else {
        request.select_files(&paths);
    }
}
