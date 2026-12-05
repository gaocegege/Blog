'use strict';

var summer = (function () {
    var indexPostClass = '.summer-index-post',
        mobileMenuButton = '.summer-mobile-menu a',
        mobileMenuCloseButton = '.summer-mobile-close-btn',
        mainMenu = '.summer-menu',
        bgCheckClass = '.bg-check',
        postBgImages = '.bg-img img',
        postCoverImg = '.summer-post-header .bg-img';

    function indexPostAnimate() {
        var posts = document.querySelectorAll(indexPostClass);
        if (!posts.length) {
            return;
        }

        if ('IntersectionObserver' in window) {
            var observer = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    if (entry.isIntersecting) {
                        entry.target.classList.add('fadeInDown');
                        observer.unobserve(entry.target);
                    }
                });
            }, { rootMargin: '0px 0px -15% 0px' });

            posts.forEach(function (post) {
                observer.observe(post);
            });
        } else {
            posts.forEach(function (post) {
                post.classList.add('fadeInDown');
            });
        }
    }

    function mobileMenu() {
        var menu = document.querySelector(mainMenu);
        if (!menu) {
            return;
        }

        var openBtn = document.querySelector(mobileMenuButton);
        if (openBtn) {
            openBtn.addEventListener('click', function (e) {
                e.preventDefault();
                menu.classList.add('opened');
            });
        }

        var closeBtn = document.querySelector(mobileMenuCloseButton);
        if (closeBtn) {
            closeBtn.addEventListener('click', function (e) {
                e.preventDefault();
                menu.classList.remove('opened');
            });
        }
    }

    function headerTitlesBackgroundCheck() {
        if (typeof BackgroundCheck === 'undefined') {
            return;
        }
        if (document.querySelector(bgCheckClass) && document.querySelector(postBgImages)) {
            BackgroundCheck.init({
                targets: bgCheckClass,
                images: postBgImages
            });
        }
    }

    function postHeaderCoverImg() {
        var coverImage = document.querySelector('[alt="cover-image"]');
        if (!coverImage) {
            return;
        }

        var src = coverImage.getAttribute('src');
        document.querySelectorAll(postCoverImg).forEach(function (target) {
            var img = document.createElement('img');
            img.src = src;
            target.appendChild(img);
        });
        coverImage.remove();
    }

    function init() {
        indexPostAnimate();
        postHeaderCoverImg();
        mobileMenu();
        headerTitlesBackgroundCheck();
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
