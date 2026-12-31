FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /opt/sky
COPY server/requirements.txt server/
RUN pip install --no-cache-dir --disable-pip-version-check -r server/requirements.txt
COPY --chown=10001:10001 server/*.py server/schema.sql server/
COPY --chown=10001:10001 server/static/ server/static/
COPY --chown=10001:10001 app/src/main/assets/core.js app/src/main/assets/drone.svg app/src/main/assets/
USER 10001:10001
EXPOSE 8950
CMD ["python","-m","uvicorn","server.main:app","--host","0.0.0.0","--port","8950","--ws-max-size","2048","--no-access-log","--no-proxy-headers"]
