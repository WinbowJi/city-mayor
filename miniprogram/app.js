App({
  onLaunch() {
    // 引擎在页面内按需 require，这里只做全局错误兜底
    wx.onError && wx.onError(function (err) {
      console.error('[miniprogram]', err);
    });
  }
});
