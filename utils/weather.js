/**
 * 和风天气 API
 * 后续可能会更改域名 host
 * 参见：https://blog.qweather.com/announce/public-api-domain-change-to-api-host/
 */

const HEFENG_API_KEY = process.env.HEFENG_API_KEY;
const HEFENG_API_HOST = "nx3h2qhtvr.re.qweatherapi.com";

/**
 * 格式化天气
 * @param {*} text "今天"、"明天"...
 * @requires YYYY-MM-DD
 */
const formatDate = (text) => {
  const today = new Date();
  const oneDay = 1000 * 60 * 60 * 24;

  if (text.includes("今天")) return today.toISOString().split("T")[0]; // 2025-07-16
  if (text.includes("明天")) {
    const tomorrow = new Date(today.getTime() + oneDay);
    return tomorrow.toISOString().split("T")[0];
  }
  if (text.includes("后天")) {
    const dayAfter = new Date(today.getTime() + 2 * oneDay);
    return dayAfter.toISOString().split("T")[0];
  }

  // 英文日期格式（兼容性支持）
  if (text.toLowerCase().includes("today"))
    return today.toISOString().split("T")[0];
  if (text.toLowerCase().includes("tomorrow")) {
    const tomorrow = new Date(today.getTime() + oneDay);
    return tomorrow.toISOString().split("T")[0];
  }

  // 直接传入 yyyy-mm-dd 则不处理
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;

  return null; // 暂不识别
};

/**
 * 获取城市位置id - 查询天气前的准备工作
 * @param {string} text 城市的描述信息
 * @see https://dev.qweather.com/docs/api/geoapi/city-lookup/
 */
const getCityLocation = async (text) => {
  const url = `https://${HEFENG_API_HOST}/geo/v2/city/lookup?location=${encodeURIComponent(
    text
  )}`;

  try {
    const res = await fetch(url, {
      headers: {
        // Authorization: `Bearer ${HEFENG_API_KEY}`,
        "X-QW-Api-Key": HEFENG_API_KEY,
      },
    });
    const data = await res.json();

    if (data.code === "200" && data.location?.length > 0) {
      return data.location[0].id;
    }

    return null;
  } catch (error) {
    console.error("获取城市位置异常 getCityLocation", error);
    return null;
  }
};

/**
 * 查询对应时间的天气
 * @param {object} options 配置项
 * @param {string} options.city 城市名称
 * @param {string} options.date 查询日期
 * @see https://dev.qweather.com/docs/api/weather/weather-daily-forecast/
 */
const getWeather = async ({ city, date }) => {
  try {
    // 格式化日期
    const formattedDate = formatDate(date);
    if (!formattedDate) {
      console.error("无法识别日期格式:", date);
      return `无法识别日期格式："${date}"，请使用"今天"、"明天"或"后天"`;
    }

    // 获取城市位置id
    const locationId = await getCityLocation(city);
    if (!locationId) {
      console.error("无法识别城市:", city);
      return `无法识别城市："${city}"`;
    }

    // 预测的是 7 天的预报数据
    const url = `https://${HEFENG_API_HOST}/v7/weather/7d?location=${locationId}`;
    const res = await fetch(url, {
      headers: {
        // Authorization: `Bearer ${HEFENG_API_KEY}`,
        "X-QW-Api-Key": HEFENG_API_KEY,
      },
    });
    const data = await res.json();

    if (data.code !== "200") {
      console.error("天气API返回错误:", data.code);
      return { error: "获取天气数据失败" };
    }

    // 筛选出指定日期的数据
    const weatherData = data.daily.find(
      (item) => item.fxDate === formattedDate
    );
    if (!weatherData) {
      console.error("没有找到对应日期的天气数据:", formattedDate);
      return `暂无 ${formattedDate} 的天气数据`;
    }

    const result = `📍 ${city}（${formattedDate}）天气：${weatherData.textDay}，气温 ${weatherData.tempMin}°C ~ ${weatherData.tempMax}°C`;
    console.log("天气查询成功:", result);
    return result;
  } catch (error) {
    console.error("天气查询异常:", error);
    return "天气查询服务暂时不可用";
  }
};

module.exports = { getWeather };
