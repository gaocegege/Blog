var summer = (function () {
    'use strict';

    function init() {
        document.querySelectorAll('p > img').forEach(function (img) {
            if (img.parentElement) {
                img.parentElement.classList.add('with-image');
            }
        });
    }

    return {
        init: init
    };
})();

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', summer.init);
} else {
    summer.init();
}
