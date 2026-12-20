require 'json'
require 'net/http'
require_relative 'config-guard'

module StudyJudgeHealth
  def self.ready?(about, workers)
    return false unless about.is_a?(Hash) && about['version'] == StudyJudgeConfig::VERSION &&
                        workers.is_a?(Array) && workers.length <= 100
    worker = workers.find { |item| item.is_a?(Hash) && item['queue'] == StudyJudgeConfig::VERSION }
    return false unless worker && %w[available paused idle working size].all? do |key|
      value = worker[key]
      value.is_a?(Integer) && value >= 0 && value <= 1_000_000
    end
    worker['available'] > worker['paused'] && worker['idle'] + worker['working'] > 0
  end

  def self.json(path, config, port: 2358)
    # No environment proxy, redirects, token on the command line, or external network request.
    client = Net::HTTP.new('127.0.0.1', port, nil)
    client.open_timeout = 2
    client.read_timeout = 2
    request = Net::HTTP::Get.new(path)
    request[config.fetch('AUTHN_HEADER')] = config.fetch('AUTHN_TOKEN')
    body = +''
    client.request(request) do |response|
      raise 'Not ready' unless response.code == '200'
      response.read_body do |chunk|
        body << chunk
        raise 'Invalid response' if body.bytesize > 65_536
      end
    end
    JSON.parse(body)
  end
end

if $PROGRAM_NAME == __FILE__
  begin
    config = StudyJudgeConfig.read
    about = StudyJudgeHealth.json('/about', config)
    workers = StudyJudgeHealth.json('/workers', config)
    exit(StudyJudgeHealth.ready?(about, workers) ? 0 : 1)
  rescue StandardError
    # Docker health logs must not contain the private config or the upstream body.
    exit 1
  end
end
